'use client'

// Admin → Tutorials (owner 12/3). Adding a video here is all it takes for it
// to appear on the Tutorials screen (website shows WIDE cuts, app shows TALL
// cuts) — but only once it is Published, so nothing goes live before the
// owner approves it.
//
// For each cut the page reads the video's length and grabs the opening card
// (logo + title + description, clean at ~3.5 s in every Ground Goat
// tutorial) as the poster, right here in the browser, then uploads the mp4 +
// poster through the API to the marketing S3 bucket / CloudFront.

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowLeft, ArrowUp, Loader2 } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const POSTER_AT_SECONDS = 3.5
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000
const MAX_MB = 100

type Cut = 'wide' | 'tall'
interface CutInfo { video_url: string; poster_url: string | null; seconds: number | null }
interface Row {
  id: string
  feature: string
  title: string
  description: string
  sort_order: number
  published: boolean
  wide: CutInfo | null
  tall: CutInfo | null
}

const pinkBtn = 'px-3 py-1.5 rounded-lg bg-[#EC4899] text-white text-sm font-semibold disabled:opacity-50'
const grayBtn = 'px-3 py-1.5 rounded-lg bg-[#E4E4E7] text-black text-sm font-semibold disabled:opacity-50'
const input = 'w-full px-3 py-2 rounded-lg bg-white text-black text-sm outline-none focus:ring-2 focus:ring-[#EC4899]'

const len = (s: number | null | undefined) =>
  s ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : ''

interface PosterChoice { at: number; picture: File | null }

/** Any image (or video frame) drawn onto a canvas, as a JPEG at most 1280 px on its long side. */
async function toJpeg(src: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const scale = Math.min(1, 1280 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale)
  c.height = Math.round(h * scale)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return new Promise<Blob>((res, rej) =>
    c.toBlob(b => (b ? res(b) : rej(new Error('Could not make the poster'))), 'image/jpeg', 0.85))
}

async function pictureToJpeg(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode().catch(() => { throw new Error('The poster picture could not be read') })
    return await toJpeg(img, img.naturalWidth, img.naturalHeight)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Length + poster (JPEG) of a local video file: the frame at `at` seconds. */
async function readVideo(file: File, at: number): Promise<{ seconds: number; poster: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = url
    await new Promise<void>((res, rej) => {
      v.onloadedmetadata = () => res()
      v.onerror = () => rej(new Error('This file could not be read as a video'))
    })
    const seconds = v.duration
    await new Promise<void>((res, rej) => {
      v.onseeked = () => res()
      v.onerror = () => rej(new Error('Could not read the opening frame'))
      v.currentTime = Math.max(0, Math.min(at, seconds - 0.1))
    })
    const poster = await toJpeg(v, v.videoWidth, v.videoHeight)
    return { seconds, poster, width: v.videoWidth, height: v.videoHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function uploadCut(id: string, cut: Cut, file: File, choice: PosterChoice): Promise<Row> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`The ${cut} video is over ${MAX_MB} MB`)
  const read = await readVideo(file, choice.at)
  const { seconds, width, height } = read
  const poster = choice.picture ? await pictureToJpeg(choice.picture) : read.poster
  if (cut === 'wide' && width < height) throw new Error('The wide video is taller than it is wide — is it the tall cut?')
  if (cut === 'tall' && height < width) throw new Error('The tall video is wider than it is tall — is it the wide cut?')
  const fd = new FormData()
  fd.append('cut', cut)
  fd.append('seconds', String(seconds))
  fd.append('video', file, file.name)
  fd.append('poster', poster, `${cut}-poster.jpg`)
  const r = await fetchWithAuth(`${API_URL}/api/admin/tutorials/${id}/upload`, { method: 'POST', body: fd }, UPLOAD_TIMEOUT_MS)
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.detail || `Upload failed (${r.status})`)
  return body.tutorial
}

async function api(path: string, method: string, json?: unknown) {
  const r = await fetchWithAuth(`${API_URL}${path}`, {
    method,
    headers: json === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: json === undefined ? undefined : JSON.stringify(json),
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `Request failed (${r.status})`)
  return body
}

function CutBox({ row, cut, busy, onUpload, onRemove }: {
  row: Row; cut: Cut; busy: boolean
  onUpload: (f: File) => void; onRemove: () => void
}) {
  const info = row[cut]
  const label = cut === 'wide' ? 'Wide (website)' : 'Tall (app)'
  return (
    <div className="flex items-center gap-3">
      <div className={`${cut === 'wide' ? 'w-28 aspect-video' : 'w-12 aspect-[9/16]'} rounded-md overflow-hidden bg-gg-gray-800 border border-white/10 shrink-0`}>
        {info?.poster_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={info.poster_url} alt="" className="w-full h-full object-cover" />
        )}
      </div>
      <div className="text-sm">
        <div className="font-medium">{label}</div>
        <div className="text-gg-gray-400 text-xs">{info ? len(info.seconds) : 'None'}</div>
        <div className="flex gap-2 mt-1.5">
          <label className={`${grayBtn} cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            {info ? 'Replace' : 'Add'}
            <input type="file" accept="video/mp4" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUpload(f) }} />
          </label>
          {info && <button className={grayBtn} disabled={busy} onClick={onRemove}>Remove</button>}
        </div>
      </div>
    </div>
  )
}

export default function AdminTutorialsPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)        // row id, or 'new'
  const [status, setStatus] = useState<string | null>(null)
  const [draft, setDraft] = useState({ feature: '', title: '', description: '' })
  const [newFiles, setNewFiles] = useState<{ wide: File | null; tall: File | null }>({ wide: null, tall: null })
  // Poster for the next upload (Add or Replace): the frame at this time, or a
  // picture instead. Every Ground Goat tutorial holds its opening card at 3.5 s.
  const [posterAt, setPosterAt] = useState(String(POSTER_AT_SECONDS))
  const [posterPicture, setPosterPicture] = useState<File | null>(null)
  const posterChoice = (): PosterChoice => {
    const at = Number(posterAt)
    if (!isFinite(at) || at < 0) throw new Error('Poster time must be a number of seconds')
    return { at, picture: posterPicture }
  }
  const [editing, setEditing] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState({ feature: '', title: '', description: '' })

  const load = useCallback(async () => {
    try {
      const me = await fetchWithAuth(`${API_URL}/api/auth/me`).then(r => r.json())
      if (me.account_type !== 'groundgoat_admin') { router.push('/account'); return }
      setRows((await api('/api/admin/tutorials', 'GET')).tutorials || [])
    } catch (e: any) {
      setError(e?.message || 'Could not load tutorials')
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => { load() }, [load])

  const replace = (row: Row) => setRows(rs => rs.map(r => (r.id === row.id ? row : r)))

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError(null)
    try { await fn() } catch (e: any) { setError(e?.message || 'Something went wrong') }
    finally { setBusy(null); setStatus(null) }
  }

  const addNew = () => run('new', async () => {
    if (!draft.feature.trim() || !draft.title.trim()) throw new Error('Feature and title are required')
    if (!newFiles.wide && !newFiles.tall) throw new Error('Pick a wide video, a tall video, or both')
    const choice = posterChoice()
    let row: Row = (await api('/api/admin/tutorials', 'POST', { ...draft, published: false })).tutorial
    setRows(rs => [...rs, row])
    for (const cut of ['wide', 'tall'] as Cut[]) {
      const f = newFiles[cut]
      if (!f) continue
      setStatus(`Uploading the ${cut} video…`)
      row = await uploadCut(row.id, cut, f, choice)
      replace(row)
    }
    setDraft({ feature: '', title: '', description: '' })
    setNewFiles({ wide: null, tall: null })
    setPosterPicture(null)
  })

  const move = (i: number, dir: -1 | 1) => run('order', async () => {
    const ids = rows.map(r => r.id)
    const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setRows((await api('/api/admin/tutorials/reorder', 'POST', { ids })).tutorials)
  })

  if (loading) {
    return <div className="min-h-screen bg-gg-black flex items-center justify-center"><Loader2 className="animate-spin text-gg-pink" /></div>
  }

  return (
    <div className="min-h-screen bg-gg-black text-white px-6 md:px-10 pt-24 pb-12">
      <div className="max-w-5xl mx-auto">
        <Link href="/admin/dashboard" className="inline-flex items-center gap-2 text-sm text-gg-gray-300 hover:text-white">
          <ArrowLeft size={16} /> Admin dashboard
        </Link>
        <h1 className="font-display text-3xl font-bold mt-4">Tutorials</h1>
        <p className="text-sm text-gg-gray-400 mt-1">
          Subscribers see every published tutorial: the wide video on the website, the tall video in the app.
          A tutorial with only one video shows only on that side. Top of the list shows first.
          Upload the <span className="text-white">-FINAL-web.mp4</span> files (made for streaming).
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-gg-gray-300">Card picture for the next upload: the frame at</span>
          <input className={`${input} !w-20`} inputMode="decimal" value={posterAt}
            onChange={e => setPosterAt(e.target.value)} aria-label="Poster time in seconds" />
          <span className="text-gg-gray-300">seconds, or</span>
          <label className={`${grayBtn} cursor-pointer`}>
            {posterPicture ? 'Change picture' : 'Use a picture'}
            <input type="file" accept="image/*" className="hidden"
              onChange={e => { setPosterPicture(e.target.files?.[0] || null); e.target.value = '' }} />
          </label>
          {posterPicture && (
            <>
              <span className="text-gg-gray-400">{posterPicture.name}</span>
              <button className={grayBtn} onClick={() => setPosterPicture(null)}>Use the frame</button>
            </>
          )}
        </div>

        {error && <div className="mt-4 px-4 py-3 rounded-lg bg-red-500/15 text-red-300 text-sm">{error}</div>}
        {status && <div className="mt-4 px-4 py-3 rounded-lg bg-white/5 text-sm flex items-center gap-2"><Loader2 size={14} className="animate-spin" />{status}</div>}

        <div className="mt-6 space-y-4">
          {rows.length === 0 && <p className="text-gg-gray-400 text-sm">No tutorials yet. Add the first one below.</p>}
          {rows.map((row, i) => (
            <div key={row.id} className="rounded-xl bg-gg-gray-900 border border-white/10 p-4">
              <div className="flex items-start gap-4">
                <div className="flex flex-col gap-1">
                  <button className={grayBtn} disabled={!!busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={14} /></button>
                  <button className={grayBtn} disabled={!!busy || i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={14} /></button>
                </div>
                <div className="flex-1 min-w-0">
                  {editing === row.id ? (
                    <div className="space-y-2">
                      <input className={input} value={editDraft.feature} placeholder="Feature (shown under the card)"
                        onChange={e => setEditDraft({ ...editDraft, feature: e.target.value })} />
                      <input className={input} value={editDraft.title} placeholder="Title (as on the opening card)"
                        onChange={e => setEditDraft({ ...editDraft, title: e.target.value })} />
                      <input className={input} value={editDraft.description} placeholder="Short description (as on the opening card)"
                        onChange={e => setEditDraft({ ...editDraft, description: e.target.value })} />
                      <div className="flex gap-2">
                        <button className={pinkBtn} disabled={!!busy} onClick={() => run(row.id, async () => {
                          replace((await api(`/api/admin/tutorials/${row.id}`, 'PATCH', editDraft)).tutorial)
                          setEditing(null)
                        })}>Save</button>
                        <button className={grayBtn} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{row.feature}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full ${row.published ? 'bg-green-500/20 text-green-300' : 'bg-white/10 text-gg-gray-300'}`}>
                          {row.published ? 'Published' : 'Not published'}
                        </span>
                      </div>
                      <div className="text-sm text-gg-gray-300">{row.title}{row.description ? ` — ${row.description}` : ''}</div>
                    </>
                  )}
                  <div className="flex flex-wrap gap-6 mt-4">
                    {(['wide', 'tall'] as Cut[]).map(cut => (
                      <CutBox key={cut} row={row} cut={cut} busy={!!busy}
                        onUpload={f => run(row.id, async () => { const choice = posterChoice(); setStatus(`Uploading the ${cut} video…`); replace(await uploadCut(row.id, cut, f, choice)); setPosterPicture(null) })}
                        onRemove={() => run(row.id, async () => {
                          if (!confirm(`Remove the ${cut} video from "${row.feature}"?`)) return
                          replace((await api(`/api/admin/tutorials/${row.id}/${cut}`, 'DELETE')).tutorial)
                        })} />
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-2 items-stretch w-32">
                  {busy === row.id ? <Loader2 className="animate-spin self-center" size={18} /> : (
                    <>
                      {row.published ? (
                        <button className={grayBtn} disabled={!!busy} onClick={() => run(row.id, async () => {
                          replace((await api(`/api/admin/tutorials/${row.id}`, 'PATCH', { published: false })).tutorial)
                        })}>Unpublish</button>
                      ) : (
                        <button className={pinkBtn} disabled={!!busy || (!row.wide && !row.tall)} onClick={() => run(row.id, async () => {
                          replace((await api(`/api/admin/tutorials/${row.id}`, 'PATCH', { published: true })).tutorial)
                        })}>Publish</button>
                      )}
                      <button className={grayBtn} disabled={!!busy} onClick={() => {
                        setEditing(row.id)
                        setEditDraft({ feature: row.feature, title: row.title, description: row.description })
                      }}>Edit</button>
                      <button className={grayBtn} disabled={!!busy} onClick={() => run(row.id, async () => {
                        if (!confirm(`Delete "${row.feature}"? Subscribers will no longer see it.`)) return
                        await api(`/api/admin/tutorials/${row.id}`, 'DELETE')
                        setRows(rs => rs.filter(r => r.id !== row.id))
                      })}>Delete</button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-10 rounded-xl bg-gg-gray-900 border border-white/10 p-5">
          <h2 className="font-semibold mb-3">Add a tutorial</h2>
          <div className="grid gap-2 md:grid-cols-3">
            <input className={input} placeholder="Feature (e.g. Goat Search)" value={draft.feature}
              onChange={e => setDraft({ ...draft, feature: e.target.value })} />
            <input className={input} placeholder="Title (as on the opening card)" value={draft.title}
              onChange={e => setDraft({ ...draft, title: e.target.value })} />
            <input className={input} placeholder="Short description" value={draft.description}
              onChange={e => setDraft({ ...draft, description: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-6 mt-4 text-sm">
            {(['wide', 'tall'] as Cut[]).map(cut => (
              <label key={cut} className="flex items-center gap-3">
                <span className={`${grayBtn} cursor-pointer`}>{cut === 'wide' ? 'Pick wide video (website)' : 'Pick tall video (app)'}</span>
                <span className="text-gg-gray-400">{newFiles[cut]?.name || 'None'}</span>
                <input type="file" accept="video/mp4" className="hidden"
                  onChange={e => setNewFiles({ ...newFiles, [cut]: e.target.files?.[0] || null })} />
              </label>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button className={pinkBtn} disabled={!!busy} onClick={addNew}>
              {busy === 'new' ? 'Adding…' : 'Add tutorial'}
            </button>
            <span className="text-xs text-gg-gray-400">It stays unpublished until you click Publish.</span>
          </div>
        </div>
      </div>
    </div>
  )
}
