'use client'

// Tutorials (owner 12/3). Rows of short how-to videos, reached from the
// profile menu on the Explore Map and the 48-hour email. Subscribers only. The website shows the
// WIDE (16:9) cut of each video; the app shows the tall cut. The list comes
// from the backend (tutorial_videos), so a video the video session publishes
// shows up here on its own.
//
// Player (owner 12/3): small solid gray circles with icons only — pause
// (flips to play), mute (flips to unmute) and an X that closes, in that
// order, right of the progress bar. Sound is on when it starts.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { tutorialsBackHref } from '@/lib/stateAccess'
import DialogKeys from '@/components/DialogKeys'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

interface Tutorial {
  id: string
  feature: string
  title: string
  description: string
  video_url: string
  poster_url: string | null
  seconds: number | null
}

function formatLength(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return ''
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` // num-ok: video length
}

const circle =
  'w-9 h-9 rounded-full bg-[#E4E4E7] text-black flex items-center justify-center shrink-0 hover:brightness-95 transition'

function Player({ tutorial, onClose }: { tutorial: Tutorial; onClose: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(tutorial.seconds || 0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const togglePause = () => {
    const v = ref.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }

  const toggleMute = () => {
    const v = ref.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
  }

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = ref.current
    if (!v || !duration) return
    const r = e.currentTarget.getBoundingClientRect()
    v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration
  }

  const pct = duration ? Math.min(100, (time / duration) * 100) : 0

  return (
    <div className="fixed inset-0 z-[2000] bg-black/85 flex items-center justify-center p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="w-full max-w-5xl" onClick={e => e.stopPropagation()}>
        <DialogKeys onClose={onClose} />
        <div className="relative aspect-video rounded-xl overflow-hidden bg-black">
          <video
            ref={ref}
            src={tutorial.video_url}
            poster={tutorial.poster_url || undefined}
            autoPlay
            playsInline
            className="w-full h-full object-contain"
            onClick={togglePause}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
            onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={e => { if (isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration) }}
            onEnded={() => setPaused(true)}
            onVolumeChange={e => setMuted(e.currentTarget.muted)}
          />
          <div className="absolute inset-x-0 bottom-0 px-4 pb-3 pt-8 bg-gradient-to-t from-black/85 to-transparent flex items-center gap-3">
            <button className={circle} onClick={togglePause} aria-label={paused ? 'Play' : 'Pause'}>
              {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
            </button>
            <div className="flex-1 h-4 flex items-center cursor-pointer" onClick={seek}>
              <div className="relative w-full h-1 rounded bg-white/30">
                <div className="absolute inset-y-0 left-0 rounded bg-[#EC4899]" style={{ width: `${pct}%` }} />
                <div className="absolute top-1/2 -mt-1.5 w-3 h-3 rounded-full bg-white" style={{ left: `calc(${pct}% - 6px)` }} />
              </div>
            </div>
            <span className="text-xs text-white/85 tabular-nums">{formatLength(time) || '0:00'} / {formatLength(duration)}</span>
            <button className={circle} onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button className={circle} onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>
        <p className="text-center text-white font-semibold mt-4">{tutorial.feature}</p>
      </div>
    </div>
  )
}

export default function TutorialsPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tutorials, setTutorials] = useState<Tutorial[]>([])
  const [playing, setPlaying] = useState<Tutorial | null>(null)
  // Back (CONTRACT §8): the map for people who have it on the website, the
  // account page for everyone else (Basic is app-only on the website).
  const [back, setBack] = useState<'/access' | '/account'>('/account')

  useEffect(() => {
    const token = safeStorage.get('auth_token')
    if (!token) {
      router.replace(`/signin?redirect=${encodeURIComponent('/tutorials')}`)
      return
    }
    fetchWithAuth(`${API_URL}/api/auth/me`)
      .then((r) => (r.ok ? r.json() : null))
      .then((me) => { if (me) setBack(tutorialsBackHref(me)) })
      .catch(() => {})
    ;(async () => {
      try {
        const r = await fetchWithAuth(`${API_URL}/api/tutorials?platform=web`)
        if (r.status === 401 || r.status === 403) { router.replace('/'); return }
        if (!r.ok) throw new Error(String(r.status))
        setTutorials((await r.json()).tutorials || [])
      } catch {
        setError('The tutorials did not load.')
      } finally {
        setLoading(false)
      }
    })()
  }, [router])

  const close = useCallback(() => setPlaying(null), [])

  return (
    <div className="min-h-screen bg-gg-black text-white px-6 md:px-12 pt-24 pb-12">
      <div className="max-w-6xl mx-auto">
        <Link href={back} className="inline-flex items-center gap-2 text-sm text-gg-gray-300 hover:text-white transition">
          <ArrowLeft size={16} />
          {back === '/access' ? 'Back to map' : 'Back to account'}
        </Link>
        <h1 className="font-display text-4xl font-bold mt-6 mb-8">Tutorials</h1>

        {loading ? (
          <div className="flex justify-center py-24"><Loader2 className="animate-spin text-gg-pink" size={28} /></div>
        ) : error ? (
          <p className="text-gg-gray-300">{error}</p>
        ) : tutorials.length === 0 ? (
          <p className="text-gg-gray-300">No tutorials yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8">
            {tutorials.map((t, i) => (
              <button key={t.id} className="text-left group" onClick={() => setPlaying(t)}>
                {/* Border "shine" (owner 12/10): now and then a light travels once
                    around the card's edge; each card starts a little after the last. */}
                <div className="gg-shine aspect-video rounded-xl" style={{ ['--gg-shine-delay' as any]: `${(i % 6) * 1.1}s` }}>
                  <div className="gg-shine-inner bg-gg-gray-900">
                    {t.poster_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.poster_url} alt={t.title} className="w-full h-full object-cover" loading="lazy" />
                    )}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-[15px] font-semibold">{t.feature}</div>
                  <div className="text-sm text-gg-gray-400 mt-0.5">{formatLength(t.seconds)}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      {playing && <Player tutorial={playing} onClose={close} />}
    </div>
  )
}
