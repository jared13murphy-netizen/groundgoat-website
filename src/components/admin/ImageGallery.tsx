'use client'

/**
 * Staff Media Gallery (owner 12/9 as "Image Gallery"; videos + new name 12/19).
 *
 * Opened from the Admin Dashboard tile as an overlay in front of the
 * dashboard (no new page). Admins and sales people can view, search (name or
 * tag), download, upload and tag images; only the API's `can_delete` shows
 * Delete.
 *
 * The file endpoints need the Authorization header, so every picture is
 * fetched as a blob with the token and shown through an object URL. Thumbnails
 * load lazily (IntersectionObserver) with limited concurrency; every object URL
 * is revoked when the gallery closes.
 *
 * Videos are sent up in pieces (each piece is its own signed-in request) and
 * are played and downloaded through a private link the API hands out to a
 * signed-in staff request; the link expires by itself.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Loader2, Play, Search, Upload, X } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const GALLERY_URL = `${API_URL}/api/admin/gallery`
const MAX_CONCURRENT_LOADS = 4
const UPLOAD_TIMEOUT_MS = 180_000
const PART_TIMEOUT_MS = 600_000
const PART_TRIES = 3
const DEFAULT_PART_BYTES = 16 * 1024 * 1024
const VIDEO_NAME = /\.(mp4|m4v|mov|webm)$/i

function isVideoFile(f: File): boolean {
  return f.type.startsWith('video/') || VIDEO_NAME.test(f.name)
}

function formatLength(seconds: number | null): string {
  if (!seconds || !isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60) // num-ok: duration
  const sec = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

interface VideoFacts {
  duration: number | null
  width: number | null
  height: number | null
  poster: Blob | null
}

/**
 * Length, size and an opening picture of a video, read in this browser.
 * A video this browser cannot play (some phone formats) gives nulls: it still
 * uploads and downloads, it just has no preview picture.
 */
function readVideoFacts(file: File): Promise<VideoFacts> {
  return new Promise((resolve) => {
    const none: VideoFacts = { duration: null, width: null, height: null, poster: null }
    let done = false
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const finish = (facts: VideoFacts) => {
      if (done) return
      done = true
      clearTimeout(timer)
      video.removeAttribute('src')
      try { video.load() } catch { /* ignore */ }
      URL.revokeObjectURL(url)
      resolve(facts)
    }
    const timer = setTimeout(() => finish(facts()), 15_000)
    const facts = (): VideoFacts => ({
      duration: isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      width: video.videoWidth || null,
      height: video.videoHeight || null,
      poster: null,
    })
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onerror = () => finish(none)
    video.onloadeddata = () => {
      // A frame a moment in is rarely the black opening frame.
      const at = isFinite(video.duration) && video.duration > 2 ? 1 : 0
      if (at === 0) grab()
      else {
        video.onseeked = grab
        try { video.currentTime = at } catch { grab() }
      }
    }
    const grab = () => {
      const f = facts()
      try {
        if (!video.videoWidth || !video.videoHeight) return finish(f)
        const scale = Math.min(1, 960 / video.videoWidth)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) return finish(f)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob((blob) => finish({ ...f, poster: blob }), 'image/jpeg', 0.85)
      } catch {
        finish(f)
      }
    }
    video.src = url
  })
}

export interface GalleryImage {
  id: string
  name: string
  content_type: string
  size_bytes: number
  width: number | null
  height: number | null
  uploaded_by_name: string | null
  created_at: string
  tags: string[]
  kind: 'image' | 'video'
  duration_seconds: number | null
  has_thumb: boolean
}

interface Rejected {
  name: string
  reason: string
}

type Variant = 'thumb' | 'full'

// ---------------------------------------------------------------- helpers

async function plainError(res: Response, fallback: string): Promise<string> {
  if (res.status === 401) return 'Your sign-in has expired. Please sign in again.'
  if (res.status === 403) return "You don't have permission to do that."
  if (res.status === 404) return 'That file no longer exists.'
  if (res.status === 413) return 'Those files are too large to upload at once. Try fewer or smaller files.'
  try {
    const data = await res.clone().json()
    if (typeof data?.detail === 'string' && data.detail) return data.detail
  } catch {
    /* not JSON */
  }
  if (res.status >= 500) return 'The server had a problem. Please try again in a minute.'
  return fallback
}

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.'

function formatWhen(iso: string): string {
  // Treat a timestamp without a zone as UTC, then show it in the viewer's zone.
  const s = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : iso + 'Z'
  const d = new Date(s)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) // num-ok: timestamp
}

function splitTags(text: string): string[] {
  return text
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name || 'file'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keep Tab / Shift+Tab inside `container`. */
function trapTab(e: KeyboardEvent, container: HTMLElement | null) {
  if (!container) return
  const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  )
  if (items.length === 0) {
    e.preventDefault()
    container.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement as HTMLElement | null
  if (!active || !container.contains(active)) {
    e.preventDefault()
    first.focus()
  } else if (e.shiftKey && active === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}

// ---------------------------------------------------------- blob loader

/** Fetches image files with the auth token, caches object URLs, limits concurrency. */
function useBlobLoader() {
  const urls = useRef(new Map<string, string>())
  const pending = useRef(new Map<string, Promise<string>>())
  const queue = useRef<Array<() => void>>([])
  const active = useRef(0)
  const disposed = useRef(false)

  const runNext = useCallback(() => {
    while (active.current < MAX_CONCURRENT_LOADS && queue.current.length > 0) {
      const job = queue.current.shift()!
      active.current++
      job()
    }
  }, [])

  const load = useCallback(
    (id: string, variant: Variant): Promise<string> => {
      const key = `${id}:${variant}`
      const cached = urls.current.get(key)
      if (cached) return Promise.resolve(cached)
      const inFlight = pending.current.get(key)
      if (inFlight) return inFlight

      const p = new Promise<string>((resolve, reject) => {
        queue.current.push(async () => {
          try {
            const res = await fetchWithAuth(
              `${GALLERY_URL}/${encodeURIComponent(id)}/file${variant === 'thumb' ? '?thumb=1' : ''}`
            )
            if (!res.ok) throw new Error(await plainError(res, 'Could not load this file.'))
            const blob = await res.blob()
            if (disposed.current) throw new Error('closed')
            const url = URL.createObjectURL(blob)
            urls.current.set(key, url)
            resolve(url)
          } catch (err) {
            reject(err instanceof Error && err.name !== 'AbortError' ? err : new Error(NETWORK_ERROR))
          } finally {
            pending.current.delete(key)
            active.current--
            runNext()
          }
        })
        runNext()
      })
      pending.current.set(key, p)
      return p
    },
    [runNext]
  )

  const forget = useCallback((id: string) => {
    for (const v of ['thumb', 'full'] as Variant[]) {
      const key = `${id}:${v}`
      const url = urls.current.get(key)
      if (url) URL.revokeObjectURL(url)
      urls.current.delete(key)
    }
  }, [])

  useEffect(() => {
    disposed.current = false
    const map = urls.current
    const q = queue.current
    return () => {
      disposed.current = true
      q.length = 0
      map.forEach((url) => URL.revokeObjectURL(url))
      map.clear()
    }
  }, [])

  return { load, forget }
}

// ------------------------------------------------------------ thumbnail

function Thumb({
  image,
  load,
  onOpen,
}: {
  image: GalleryImage
  load: (id: string, v: Variant) => Promise<string>
  onOpen: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '200px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const isVideo = image.kind === 'video'
  const noPicture = isVideo && !image.has_thumb
  const length = isVideo ? formatLength(image.duration_seconds) : ''

  useEffect(() => {
    if (!visible || noPicture) return
    let cancelled = false
    load(image.id, 'thumb').then(
      (url) => !cancelled && setSrc(url),
      () => !cancelled && setFailed(true)
    )
    return () => {
      cancelled = true
    }
  }, [visible, image.id, load, noPicture])

  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      aria-label={isVideo ? `Play ${image.name}` : `Open ${image.name}`}
      className="relative block w-full aspect-[4/3] bg-gg-gray-900 rounded-lg overflow-hidden focus:outline-none focus:ring-2 focus:ring-gg-pink"
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={image.name} className="w-full h-full object-cover" />
      ) : noPicture ? (
        <span className="w-full h-full flex items-center justify-center text-gg-gray-400 text-xs">Video</span>
      ) : (
        <span className="w-full h-full flex items-center justify-center text-gg-gray-500 text-xs">
          {failed ? 'Could not load' : <Loader2 className="animate-spin" size={20} aria-hidden="true" />}
        </span>
      )}
      {isVideo && (
        <>
          <span
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            aria-hidden="true"
          >
            <span className="flex items-center justify-center h-11 w-11 rounded-full bg-black/70 text-white">
              <Play size={22} fill="currentColor" />
            </span>
          </span>
          {length && (
            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white pointer-events-none">
              {length}
            </span>
          )}
        </>
      )}
    </button>
  )
}

// ----------------------------------------------------------- tag editor

function TagEditor({
  tags,
  busy,
  onAdd,
  onRemove,
  onPick,
}: {
  tags: string[]
  busy: boolean
  onAdd: (tags: string[]) => void
  onRemove: (tag: string) => void
  onPick: (tag: string) => void
}) {
  const [text, setText] = useState('')
  const commit = () => {
    const add = splitTags(text).filter((t) => !tags.includes(t))
    setText('')
    if (add.length) onAdd(Array.from(new Set(add)))
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center overflow-hidden rounded-full bg-gg-gray-600 text-white text-xs">
          <button
            type="button"
            onClick={() => onPick(t)}
            className="!bg-transparent pl-3 pr-1 py-1 hover:underline focus:outline-none focus:underline"
            aria-label={`Search for tag ${t}`}
          >
            {t}
          </button>
          <button
            type="button"
            onClick={() => onRemove(t)}
            disabled={busy}
            className="!bg-transparent pr-2.5 pl-1 py-1 text-gg-gray-300 hover:text-white disabled:opacity-50"
            aria-label={`Remove tag ${t}`}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={text}
        list="gg-gallery-tags"
        onChange={(e) => {
          const v = e.target.value
          if (v.includes(',')) {
            // Commit everything before the last comma; keep the rest typed.
            const parts = v.split(',')
            const rest = parts.pop() ?? ''
            const add = splitTags(parts.join(',')).filter((t) => !tags.includes(t))
            setText(rest)
            if (add.length) onAdd(Array.from(new Set(add)))
          } else {
            setText(v)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
        placeholder="Add a tag"
        aria-label="Add a tag"
        className="w-32 bg-white border border-gg-gray-300 rounded-full px-3 py-1 text-black text-xs placeholder-gg-gray-500 focus:outline-none focus:border-gg-pink"
      />
    </div>
  )
}

function TagOptions({ allTags }: { allTags: string[] }) {
  return (
    <datalist id="gg-gallery-tags">
      {allTags.map((t) => (
        <option key={t} value={t} />
      ))}
    </datalist>
  )
}

// -------------------------------------------------------------- gallery

export default function ImageGallery({ onClose }: { onClose: () => void }) {
  const { load, forget } = useBlobLoader()

  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [images, setImages] = useState<GalleryImage[]>([])
  const [allTags, setAllTags] = useState<string[]>([])
  const [canDelete, setCanDelete] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [staged, setStaged] = useState<File[]>([])
  const [batchTags, setBatchTags] = useState('')
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [storageOk, setStorageOk] = useState(true)
  const partBytes = useRef(DEFAULT_PART_BYTES)
  const cancelRef = useRef(false)
  const [rejected, setRejected] = useState<Rejected[]>([])
  const [dragging, setDragging] = useState(false)

  const [viewer, setViewer] = useState<GalleryImage | null>(null)
  const [fullSrc, setFullSrc] = useState<string | null>(null)
  const [fullError, setFullError] = useState<string | null>(null)
  const [viewerError, setViewerError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [tagBusy, setTagBusy] = useState(false)

  const panelRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const requestSeq = useRef(0)
  const lastFocus = useRef<HTMLElement | null>(null)

  // Debounce the search box into the query.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const fetchList = useCallback(async (q: string) => {
    const seq = ++requestSeq.current
    setLoading(true)
    setError(null)
    try {
      const res = await fetchWithAuth(`${GALLERY_URL}${q ? `?q=${encodeURIComponent(q)}` : ''}`)
      if (seq !== requestSeq.current) return
      if (!res.ok) {
        setError(await plainError(res, 'Could not load the gallery.'))
        return
      }
      const data = await res.json()
      if (seq !== requestSeq.current) return
      setImages(Array.isArray(data?.images) ? data.images.map(normalize) : [])
      setAllTags(Array.isArray(data?.all_tags) ? data.all_tags : [])
      setCanDelete(Boolean(data?.can_delete))
      setStorageOk(data?.storage_ok !== false)
      if (Number(data?.video_part_bytes) > 0) partBytes.current = Number(data.video_part_bytes)
    } catch {
      if (seq === requestSeq.current) setError(NETWORK_ERROR)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchList(query)
  }, [query, fetchList])

  // Focus the search box on open; restore focus on close; lock page scroll.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    searchRef.current?.focus()
    return () => {
      document.body.style.overflow = prevOverflow
      prevFocus?.focus?.()
    }
  }, [])

  const playLink = useCallback(async (id: string, forDownload: boolean): Promise<string | null> => {
    let res: Response
    try {
      res = await fetchWithAuth(`${GALLERY_URL}/${encodeURIComponent(id)}/play${forDownload ? '?download=1' : ''}`)
    } catch {
      throw new Error(NETWORK_ERROR)
    }
    if (!res.ok) throw new Error(await plainError(res, 'Could not load this video.'))
    const data = await res.json().catch(() => null)
    return typeof data?.url === 'string' && data.url ? data.url : null
  }, [])

  // Load the full picture when the viewer opens.
  useEffect(() => {
    if (!viewer) return
    let cancelled = false
    setFullSrc(null)
    setFullError(null)
    const fail = (err: unknown) =>
      !cancelled && setFullError(err instanceof Error ? err.message : 'Could not load this file.')
    if (viewer.kind === 'video') {
      // A private link that expires by itself; with none (no storage bucket,
      // a developer's machine) the whole file is fetched like a picture.
      playLink(viewer.id, false).then((url) => {
        if (cancelled) return
        if (url) setFullSrc(url)
        else load(viewer.id, 'full').then((u) => !cancelled && setFullSrc(u), fail)
      }, fail)
    } else {
      load(viewer.id, 'full').then((url) => !cancelled && setFullSrc(url), fail)
    }
    return () => {
      cancelled = true
    }
    // Only reload when a different photo opens, not on tag edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer?.id, load, playLink])

  const openViewer = (img: GalleryImage) => {
    lastFocus.current = document.activeElement as HTMLElement | null
    setViewerError(null)
    setConfirmDelete(false)
    setViewer(img)
  }

  const closeViewer = useCallback(() => {
    setViewer(null)
    setConfirmDelete(false)
    setViewerError(null)
    const back = lastFocus.current
    setTimeout(() => back?.focus?.(), 0)
  }, [])

  // Focus into the viewer when it opens.
  useEffect(() => {
    if (viewer) viewerRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [viewer?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the topmost layer; Tab stays in the topmost layer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (confirmDelete) setConfirmDelete(false)
        else if (viewer) closeViewer()
        else onClose()
      } else if (e.key === 'Tab') {
        trapTab(e, viewer ? viewerRef.current : panelRef.current)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [viewer, confirmDelete, closeViewer, onClose])

  // ---------------------------------------------------------- download
  const download = async (img: GalleryImage) => {
    setDownloading(img.id)
    try {
      if (img.kind === 'video') {
        // Straight from storage through a private link: a video is never
        // pulled whole into this page's memory first.
        const url = await playLink(img.id, true)
        if (url) {
          const a = document.createElement('a')
          a.href = url
          a.download = img.name || 'video'
          document.body.appendChild(a)
          a.click()
          a.remove()
          return
        }
      }
      const res = await fetchWithAuth(
        `${GALLERY_URL}/${encodeURIComponent(img.id)}/file?download=1`,
        {},
        UPLOAD_TIMEOUT_MS
      )
      if (!res.ok) {
        const msg = await plainError(res, 'Could not download this file.')
        if (viewer) setViewerError(msg)
        else setError(msg)
        return
      }
      saveBlob(await res.blob(), img.name)
    } catch (err) {
      const msg = err instanceof Error && err.message && err.name !== 'AbortError' && err.name !== 'TypeError'
        ? err.message
        : NETWORK_ERROR
      if (viewer) setViewerError(msg)
      else setError(msg)
    } finally {
      setDownloading(null)
    }
  }

  // ------------------------------------------------------------ upload
  const stageFiles = (list: FileList | File[] | null) => {
    if (!list) return
    const files = Array.from(list)
    const usable = (f: File) => f.type.startsWith('image/') || isVideoFile(f)
    const ok = files.filter(usable)
    const bad = files
      .filter((f) => !usable(f))
      .map((f) => ({ name: f.name, reason: 'Not a picture or a video.' }))
    setRejected(bad)
    setStaged(ok)
    setBatchTags('')
  }

  const cancelUpload = () => {
    setStaged([])
    setBatchTags('')
  }

  /**
   * One video, sent up in pieces. Returns the saved item, or a plain reason
   * it was not saved. `stop` is true when retrying the rest is pointless.
   */
  const uploadVideo = async (
    f: File,
    tags: string[],
    label: string
  ): Promise<{ item?: GalleryImage; reason?: string; stop?: boolean; cancelled?: boolean }> => {
    setProgress(`${label}: getting ready…`)
    const facts = await readVideoFacts(f)
    const start = await fetchWithAuth(`${GALLERY_URL}/videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: f.name, size_bytes: f.size, tags }),
    })
    if (!start.ok) {
      return {
        reason: await plainError(start, 'The upload did not work. Please try again.'),
        stop: start.status === 401 || start.status === 403 || start.status === 503,
      }
    }
    const started = await start.json()
    const id = String(started?.id ?? '')
    const size = Number(started?.part_bytes) > 0 ? Number(started.part_bytes) : partBytes.current
    const giveUp = async () => {
      try {
        await fetchWithAuth(`${GALLERY_URL}/videos/${encodeURIComponent(id)}/upload`, { method: 'DELETE' })
      } catch {
        /* the server clears unfinished uploads by itself after a day */
      }
    }
    const count = Math.max(1, Math.ceil(f.size / size))
    for (let n = 1; n <= count; n++) {
      if (cancelRef.current) {
        await giveUp()
        return { cancelled: true }
      }
      setProgress(`${label}: ${Math.floor(((n - 1) / count) * 100)}%`) // num-ok: upload progress
      const piece = f.slice((n - 1) * size, Math.min(f.size, n * size))
      let sent = false
      let reason = NETWORK_ERROR
      for (let attempt = 1; attempt <= PART_TRIES && !sent; attempt++) {
        try {
          const res = await fetchWithAuth(
            `${GALLERY_URL}/videos/${encodeURIComponent(id)}/parts/${n}`,
            { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: piece },
            PART_TIMEOUT_MS
          )
          if (res.ok) sent = true
          else {
            reason = await plainError(res, 'The upload did not work. Please try again.')
            // The server's own answer (not a video, signed out…) will not change on a retry.
            if (res.status < 500) attempt = PART_TRIES
          }
        } catch {
          reason = NETWORK_ERROR
        }
        if (!sent && attempt < PART_TRIES) await new Promise((r) => setTimeout(r, 2000 * attempt))
      }
      if (!sent) {
        await giveUp()
        return { reason }
      }
    }
    if (facts.poster) {
      try {
        const form = new FormData()
        form.append('file', facts.poster, 'poster.jpg')
        await fetchWithAuth(`${GALLERY_URL}/videos/${encodeURIComponent(id)}/poster`, { method: 'POST', body: form })
      } catch {
        /* a video without a preview picture is still a saved video */
      }
    }
    setProgress(`${label}: finishing…`)
    const done = await fetchWithAuth(
      `${GALLERY_URL}/videos/${encodeURIComponent(id)}/complete`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration_seconds: facts.duration, width: facts.width, height: facts.height }),
      },
      UPLOAD_TIMEOUT_MS
    )
    if (!done.ok) {
      const reason = await plainError(done, 'The upload did not work. Please try again.')
      await giveUp()
      return { reason }
    }
    return { item: normalize(await done.json()) }
  }

  const upload = async () => {
    if (staged.length === 0) return
    setUploading(true)
    setError(null)
    cancelRef.current = false
    try {
      // One file per request (a video: one piece per request): keeps each
      // request small for the server.
      const tags = Array.from(new Set(splitTags(batchTags)))
      const failed: File[] = []
      let position = 0
      for (const f of staged) {
        position++
        if (cancelRef.current) {
          failed.push(f)
          continue
        }
        if (isVideoFile(f) && !f.type.startsWith('image/')) {
          const label = staged.length > 1 ? `${f.name} (${position} of ${staged.length})` : f.name
          let out: Awaited<ReturnType<typeof uploadVideo>>
          try {
            out = await uploadVideo(f, tags, label)
          } catch {
            out = { reason: NETWORK_ERROR }
          }
          if (out.item) {
            const item = out.item
            setImages((prev) => [item, ...prev.filter((p) => p.id !== item.id)])
          } else {
            failed.push(f)
            if (out.reason) setError(`${f.name}: ${out.reason}`)
            if (out.stop) break
          }
          continue
        }
        setProgress(staged.length > 1 ? `${f.name} (${position} of ${staged.length})` : f.name)
        const form = new FormData()
        form.append('files', f, f.name)
        if (tags.length) form.append('tags', tags.join(','))
        const res = await fetchWithAuth(GALLERY_URL, { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS)
        if (!res.ok) {
          failed.push(f)
          setError(await plainError(res, 'The upload did not work. Please try again.'))
          if (res.status === 400 || res.status === 401 || res.status === 403) break
          continue
        }
        const data = await res.json()
        const added: GalleryImage[] = Array.isArray(data?.images) ? data.images.map(normalize) : []
        const rej: Rejected[] = Array.isArray(data?.rejected) ? data.rejected : []
        setImages((prev) => [...added, ...prev.filter((p) => !added.some((a) => a.id === p.id))])
        setRejected((prev) => [...prev, ...rej])
      }
      if (tags.length) setAllTags((prev) => Array.from(new Set([...prev, ...tags])).sort())
      if (failed.length) { setStaged(failed); return }
      setStaged([])
      setBatchTags('')
    } catch {
      setError(NETWORK_ERROR)
    } finally {
      setUploading(false)
      setProgress(null)
      cancelRef.current = false
    }
  }

  // ------------------------------------------------------------ delete
  const doDelete = async () => {
    if (!viewer) return
    const img = viewer
    setDeleting(true)
    setViewerError(null)
    try {
      const res = await fetchWithAuth(`${GALLERY_URL}/${encodeURIComponent(img.id)}`, { method: 'DELETE' })
      if (!res.ok) {
        setViewerError(await plainError(res, 'Could not delete this image.'))
        setConfirmDelete(false)
        return
      }
      setImages((prev) => prev.filter((p) => p.id !== img.id))
      forget(img.id)
      setViewer(null)
      setConfirmDelete(false)
      setTimeout(() => searchRef.current?.focus(), 0)
    } catch {
      setViewerError(NETWORK_ERROR)
      setConfirmDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  // -------------------------------------------------------------- tags
  const saveTags = async (img: GalleryImage, next: string[]) => {
    const before = img.tags
    const apply = (tags: string[]) => {
      setImages((prev) => prev.map((p) => (p.id === img.id ? { ...p, tags } : p)))
      setViewer((v) => (v && v.id === img.id ? { ...v, tags } : v))
    }
    apply(next) // optimistic
    setTagBusy(true)
    setViewerError(null)
    try {
      const res = await fetchWithAuth(`${GALLERY_URL}/${encodeURIComponent(img.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: next }),
      })
      if (!res.ok) {
        apply(before)
        setViewerError(await plainError(res, 'Could not save the tags. Please try again.'))
        return
      }
      const data = await res.json().catch(() => null)
      const saved: string[] = Array.isArray(data?.tags) ? data.tags : next
      apply(saved)
      setAllTags((prev) => Array.from(new Set([...prev, ...saved])).sort())
    } catch {
      apply(before)
      setViewerError(NETWORK_ERROR)
    } finally {
      setTagBusy(false)
    }
  }

  // Tags already in use, most used first (counted over the loaded images), for the upload bar.
  const commonTags = useMemo(() => {
    const n = new Map<string, number>()
    for (const img of images) for (const t of img.tags) n.set(t, (n.get(t) || 0) + 1)
    return [...allTags].sort((x, y) => (n.get(y) || 0) - (n.get(x) || 0) || x.localeCompare(y)).slice(0, 30)
  }, [allTags, images])

  const toggleBatchTag = (tag: string) => {
    setBatchTags((prev) => {
      const cur = Array.from(new Set(splitTags(prev)))
      const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]
      return next.join(', ')
    })
  }

  const pickTag = (tag: string) => {
    setViewer(null)
    setConfirmDelete(false)
    setViewerError(null)
    setSearch(tag)
    setTimeout(() => searchRef.current?.focus(), 0)
  }

  // ------------------------------------------------------------ render
  const uploadButton = (
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={uploading}
      className="inline-flex items-center gap-2 bg-gg-pink text-gg-black font-semibold rounded-lg px-4 py-2.5 hover:bg-gg-pink-dark disabled:opacity-60"
    >
      <Upload size={18} aria-hidden="true" />
      Upload
    </button>
  )

  return (
    <div className="fixed inset-0 z-[100] flex items-stretch justify-center sm:p-6">
      {/* Dimmed dashboard behind */}
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={onClose} />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gg-gallery-title"
        tabIndex={-1}
        className={`relative w-full max-w-7xl bg-gg-gray-800 sm:rounded-2xl border border-gg-gray-700 flex flex-col overflow-hidden ${
          dragging ? 'ring-4 ring-gg-pink' : ''
        }`}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault()
            setDragging(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          if (!uploading) stageFiles(e.dataTransfer?.files ?? null)
        }}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center gap-3 p-4 sm:p-6 border-b border-gg-gray-700">
          <h2 id="gg-gallery-title" className="font-display text-2xl font-bold text-white mr-auto">
            Media Gallery
          </h2>
          <div className="order-last sm:order-none w-full sm:w-72 relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gg-gray-500"
              size={18}
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or tag"
              aria-label="Search by name or tag"
              className="w-full bg-white border border-gg-gray-300 rounded-lg pl-10 pr-9 py-2.5 text-black placeholder-gg-gray-500 focus:outline-none focus:border-gg-pink"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gg-gray-500 hover:text-black p-1"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          {uploadButton}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 font-semibold rounded-lg px-4 py-2.5 btn-fill-gray"
          >
            <X size={18} aria-hidden="true" />
            Close
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,.mov,.mp4,.m4v,.webm"
            multiple
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              stageFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>

        {/* Status area */}
        {(staged.length > 0 || uploading || error || rejected.length > 0 || !storageOk) && (
          <div className="px-4 sm:px-6 pt-4 space-y-3">
            {!storageOk && (
              <p className="text-sm text-white bg-red-700 rounded-lg px-3 py-2" role="alert">
                The gallery&apos;s storage is not set up on this server, so uploads are turned off. Please tell
                support.
              </p>
            )}
            {staged.length > 0 && (
              <div className="bg-gg-gray-900 border border-gg-gray-700 rounded-lg p-3 flex flex-wrap items-center gap-3">
                <span className="text-sm text-white">
                  {staged.length} file{staged.length === 1 ? '' : 's'} ready
                </span>
                <input
                  type="text"
                  value={batchTags}
                  list="gg-gallery-tags"
                  onChange={(e) => setBatchTags(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      upload()
                    }
                  }}
                  disabled={uploading}
                  placeholder="Tags, separated by commas (optional)"
                  aria-label="Tags for these files (optional), separated by commas"
                  className="flex-1 min-w-[12rem] bg-white border border-gg-gray-300 rounded-lg px-3 py-2 text-black text-sm placeholder-gg-gray-500 focus:outline-none focus:border-gg-pink"
                />
                <button
                  type="button"
                  onClick={upload}
                  disabled={uploading}
                  className="inline-flex items-center gap-2 bg-gg-pink text-gg-black font-semibold rounded-lg px-4 py-2 text-sm hover:bg-gg-pink-dark disabled:opacity-60"
                >
                  {uploading ? (
                    <Loader2 className="animate-spin" size={16} aria-hidden="true" />
                  ) : (
                    <Upload size={16} aria-hidden="true" />
                  )}
                  {uploading ? 'Uploading…' : 'Upload'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (uploading) {
                      cancelRef.current = true
                      setProgress('Stopping…')
                    } else cancelUpload()
                  }}
                  className="font-semibold rounded-lg px-4 py-2 text-sm btn-fill-gray"
                >
                  {uploading ? 'Stop' : 'Cancel'}
                </button>
                {commonTags.length > 0 && (
                  <div className="w-full flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gg-gray-300">Tags already in use (click to add):</span>
                    {commonTags.map((t) => {
                      const on = splitTags(batchTags).includes(t)
                      return (
                        <button
                          key={t}
                          type="button"
                          disabled={uploading}
                          aria-pressed={on}
                          onClick={() => toggleBatchTag(t)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-60 ${
                            on ? 'bg-gg-pink text-gg-black' : 'btn-fill-gray'
                          }`}
                        >
                          {t}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            {uploading && (
              <p className="text-sm text-gg-gray-300" role="status">
                {progress ? `Uploading ${progress}` : `Uploading ${staged.length} file${staged.length === 1 ? '' : 's'}…`}
                {' '}Keep this window open until it finishes.
              </p>
            )}
            {error && (
              <p className="text-sm text-white bg-red-700 rounded-lg px-3 py-2" role="alert">
                {error}
              </p>
            )}
            {rejected.length > 0 && (
              <div className="text-sm bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-3 py-2" role="alert">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-white font-semibold">
                    {rejected.length} file{rejected.length === 1 ? ' was' : 's were'} not uploaded:
                  </p>
                  <button
                    type="button"
                    onClick={() => setRejected([])}
                    aria-label="Dismiss the list of files not uploaded"
                    className="text-gg-gray-400 hover:text-white"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                <ul className="mt-1 text-gg-gray-300 space-y-0.5">
                  {rejected.map((r, i) => (
                    <li key={`${r.name}-${i}`}>
                      <span className="text-white">{r.name}</span> — {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {loading && images.length === 0 ? (
            <div className="h-48 flex items-center justify-center">
              <Loader2 className="animate-spin text-gg-pink" size={32} aria-label="Loading the gallery" />
            </div>
          ) : images.length === 0 ? (
            !error && (
              <div className="h-64 flex flex-col items-center justify-center gap-4 text-center">
                <p className="text-gg-gray-300">{query ? `Nothing matches "${query}"` : 'No pictures or videos yet'}</p>
                {!query && uploadButton}
              </div>
            )
          ) : (
            <ul
              className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 ${
                loading ? 'opacity-60' : ''
              }`}
            >
              {images.map((img) => (
                <li key={img.id} className="min-w-0">
                  <Thumb image={img} load={load} onOpen={() => openViewer(img)} />
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="block flex-1 min-w-0 truncate text-xs text-gg-gray-300" title={img.name}>
                      {img.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => download(img)}
                      disabled={downloading === img.id}
                      aria-label={`Download ${img.name}`}
                      title="Download"
                      className="shrink-0 inline-flex items-center justify-center h-7 w-7 rounded-full disabled:opacity-60 btn-fill-gray"
                    >
                      {downloading === img.id ? (
                        <Loader2 className="animate-spin" size={14} aria-hidden="true" />
                      ) : (
                        <Download size={14} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <TagOptions allTags={allTags} />
      </div>

      {/* Large photo, on top of the gallery */}
      {viewer && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6">
          <div className="absolute inset-0 bg-black/80" aria-hidden="true" onClick={closeViewer} />
          <div
            ref={viewerRef}
            role="dialog"
            aria-modal="true"
            aria-label={viewer.name}
            tabIndex={-1}
            className="relative max-w-full max-h-full flex flex-col items-center gap-3 overflow-y-auto"
          >
            <div className="flex items-center justify-center min-h-[30vh] min-w-[50vw]">
              {fullSrc && viewer.kind === 'video' ? (
                <video
                  key={viewer.id}
                  src={fullSrc}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-[95vw] max-h-[70vh] rounded-lg bg-black"
                  onError={() => {
                    setFullSrc(null)
                    setFullError(
                      'This browser cannot play this video. Use Download to watch it on your computer.'
                    )
                  }}
                >
                  Your browser cannot play this video.
                </video>
              ) : fullSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={fullSrc}
                  alt={viewer.name}
                  className="max-w-[95vw] max-h-[70vh] object-contain rounded-lg"
                />
              ) : null}
              {fullSrc ? null : fullError ? (
                <p className="text-white">{fullError}</p>
              ) : (
                <Loader2 className="animate-spin text-gg-pink" size={36} aria-label="Loading" />
              )}
            </div>
            <div className="text-center max-w-[95vw]">
              <p className="text-white font-semibold break-all">{viewer.name}</p>
              <p className="text-xs text-gg-gray-400">
                Uploaded by {viewer.uploaded_by_name || 'unknown'}
                {formatWhen(viewer.created_at) ? ` · ${formatWhen(viewer.created_at)}` : ''}
              </p>
            </div>
            <TagEditor
              tags={viewer.tags}
              busy={tagBusy}
              onAdd={(add) => saveTags(viewer, [...viewer.tags, ...add])}
              onRemove={(t) => saveTags(viewer, viewer.tags.filter((x) => x !== t))}
              onPick={pickTag}
            />
            {viewerError && (
              <p className="text-sm text-white bg-red-700 rounded-lg px-3 py-2" role="alert">
                {viewerError}
              </p>
            )}
            {confirmDelete ? (
              <div className="flex flex-wrap items-center justify-center gap-3 bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3">
                <span className="text-white text-sm">
                  {viewer.kind === 'video' ? 'Delete this video?' : 'Delete this image?'}
                </span>
                <button
                  type="button"
                  onClick={doDelete}
                  disabled={deleting}
                  data-confirm-delete
                  className="inline-flex items-center gap-2 bg-red-600 text-white font-semibold rounded-lg px-4 py-2 text-sm hover:bg-red-700 disabled:opacity-60"
                >
                  {deleting && <Loader2 className="animate-spin" size={14} aria-hidden="true" />}
                  Yes, delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="font-semibold rounded-lg px-4 py-2 text-sm btn-fill-gray"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => download(viewer)}
                  disabled={downloading === viewer.id}
                  data-autofocus
                  className="inline-flex items-center gap-2 bg-gg-pink text-gg-black font-semibold rounded-lg px-4 py-2 hover:bg-gg-pink-dark disabled:opacity-60"
                >
                  {downloading === viewer.id ? (
                    <Loader2 className="animate-spin" size={16} aria-hidden="true" />
                  ) : (
                    <Download size={16} aria-hidden="true" />
                  )}
                  Download
                </button>
                <button
                  type="button"
                  onClick={closeViewer}
                  className="font-semibold rounded-lg px-4 py-2 btn-fill-gray"
                >
                  Close
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(true)
                      setTimeout(
                        () => viewerRef.current?.querySelector<HTMLElement>('[data-confirm-delete]')?.focus(),
                        0
                      )
                    }}
                    className="bg-red-600 text-white font-semibold rounded-lg px-4 py-2 hover:bg-red-700"
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function normalize(raw: any): GalleryImage {
  return {
    id: String(raw?.id ?? ''),
    name: String(raw?.name ?? ''),
    content_type: String(raw?.content_type ?? ''),
    size_bytes: Number(raw?.size_bytes) || 0,
    width: raw?.width ?? null,
    height: raw?.height ?? null,
    uploaded_by_name: raw?.uploaded_by_name ?? null,
    created_at: String(raw?.created_at ?? ''),
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : [],
    kind: raw?.kind === 'video' ? 'video' : 'image',
    duration_seconds: Number(raw?.duration_seconds) > 0 ? Number(raw.duration_seconds) : null,
    // Older API answers have no has_thumb: every picture has a preview.
    has_thumb: raw?.has_thumb === undefined ? raw?.kind !== 'video' : Boolean(raw.has_thumb),
  }
}
