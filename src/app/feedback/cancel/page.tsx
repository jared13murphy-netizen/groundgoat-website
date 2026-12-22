'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { buildAnswer, TEXT_MAX } from '@/lib/cancelFeedback'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

type Reason = { key: string; label: string; follow_up?: string }
type Status = 'loading' | 'ready' | 'saving' | 'saved' | 'expired'

function FeedbackInner() {
  const token = useSearchParams().get('t') || ''
  const [status, setStatus] = useState<Status>('loading')
  const [reasons, setReasons] = useState<Reason[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [comeBack, setComeBack] = useState('')
  const [comments, setComments] = useState('')
  const [featureText, setFeatureText] = useState('')
  const [toolText, setToolText] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) { setStatus('expired'); return }
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`${API_URL}/api/cancel-feedback?t=${encodeURIComponent(token)}`)
        if (!res.ok) throw new Error('expired')
        const data = await res.json()
        if (cancelled) return
        setReasons(data.reasons || [])
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('expired')
      }
    })()
    return () => { cancelled = true }
  }, [token])

  const toggle = (key: string) =>
    setPicked(p => (p.includes(key) ? p.filter(k => k !== key) : [...p, key]))

  const send = async () => {
    setError('')
    const answer = buildAnswer(token, picked, reasons.map(r => r.key), comeBack, comments, featureText, toolText)
    if (!answer) { setError('Pick a reason or write a few words.'); return }
    setStatus('saving')
    try {
      const res = await fetch(`${API_URL}/api/cancel-feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(answer),
      })
      if (res.status === 404) { setStatus('expired'); return }
      if (!res.ok) throw new Error('not saved')
      setStatus('saved')
    } catch {
      setStatus('ready')
      setError('That did not go through. Please try again.')
    }
  }

  return (
    <div className="min-h-screen bg-gg-gray-950 text-white flex items-center justify-center px-6 pt-28 pb-12">
      <div className="max-w-lg w-full bg-white text-gray-900 rounded-2xl shadow-xl p-8">
        <Image src="/logo-transparent.png" alt="Ground Goat" width={140} height={88} className="mx-auto mb-6" priority />

        {status === 'loading' && (
          <div className="text-center"><Loader2 className="mx-auto text-gg-pink animate-spin" size={36} /></div>
        )}

        {status === 'expired' && (
          <p className="text-center text-gray-700">
            This link has expired. You can still tell us anything at{' '}
            <a href="mailto:info@groundgoat.com" className="text-gg-pink underline">info@groundgoat.com</a>.
          </p>
        )}

        {status === 'saved' && (
          <div className="text-center">
            <CheckCircle2 className="mx-auto mb-4 text-green-600" size={40} />
            <h1 className="text-xl font-semibold mb-2">Thank you.</h1>
            <p className="text-gray-600">We read every answer. You can come back to Ground Goat anytime.</p>
          </div>
        )}

        {(status === 'ready' || status === 'saving') && (
          <>
            <h1 className="text-xl font-semibold mb-1">Tell us why you left</h1>
            <p className="text-gray-600 mb-6">It takes about a minute. Every answer helps.</p>

            <fieldset className="mb-6">
              <legend className="font-semibold mb-3">Why did you cancel? Pick any that fit.</legend>
              <div className="flex flex-col gap-2">
                {reasons.map(r => (
                  <div key={r.key}>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input type="checkbox" className="h-5 w-5 accent-gg-pink" checked={picked.includes(r.key)}
                             onChange={() => toggle(r.key)} />
                      <span>{r.label}</span>
                    </label>
                    {r.follow_up && picked.includes(r.key) && (
                      <input type="text" aria-label={r.follow_up} placeholder={r.follow_up} maxLength={TEXT_MAX}
                             value={r.key === 'missing_feature' ? featureText : toolText}
                             onChange={e => (r.key === 'missing_feature' ? setFeatureText(e.target.value) : setToolText(e.target.value))}
                             className="mt-2 ml-8 w-[calc(100%-2rem)] border border-gray-300 rounded-lg p-2 text-gray-900" />
                    )}
                  </div>
                ))}
              </div>
            </fieldset>

            <label className="block font-semibold mb-2" htmlFor="come-back">What would bring you back?</label>
            <textarea id="come-back" rows={3} maxLength={TEXT_MAX} value={comeBack}
                      onChange={e => setComeBack(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-3 mb-5 text-gray-900" />

            <label className="block font-semibold mb-2" htmlFor="comments">Anything else you want us to know?</label>
            <textarea id="comments" rows={3} maxLength={TEXT_MAX} value={comments}
                      onChange={e => setComments(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-3 mb-5 text-gray-900" />

            {error && <p className="text-red-600 text-sm mb-3" role="alert">{error}</p>}
            <button onClick={send} disabled={status === 'saving'}
                    className="w-full bg-gray-900 text-white font-semibold rounded-xl py-3 disabled:opacity-60 flex items-center justify-center gap-2">
              {status === 'saving' && <Loader2 size={18} className="animate-spin" />}
              Send
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default function CancelFeedbackPage() {
  return (
    <Suspense fallback={null}>
      <FeedbackInner />
    </Suspense>
  )
}
