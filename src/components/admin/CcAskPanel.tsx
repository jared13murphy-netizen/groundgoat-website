'use client'

/**
 * Command Center "smart search": a white pill search box for the header plus a
 * slide-out answer panel. The panel background is the same pink gradient +
 * rising sparkles as the Goat Search "Goat Analysis" panel in MapChatPanel.tsx.
 * Admin-only (the Command Center itself is admin-only).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Send, Search, X } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
// Ask Goat often needs 15-25 s (several lookups, then the written answer).
// fetchWithAuth gives up after 20 s by default, so questions came back
// "aborted" (owner 12/15). Wait up to 3 minutes (the API load balancer allows 5).
const ASK_TIMEOUT_MS = 180_000

type Cell = string | number | null
type AskTable = { title?: string; columns: string[]; rows: Cell[][] }
type Turn = {
  id: number
  q: string
  pending: boolean
  a?: string
  tables?: AskTable[]
  queries?: string[]
  ms?: number
  error?: string
  status?: string   // what Ask Goat is looking up right now (streamed, owner 12/15)
  live?: string     // the answer as it is being written
}

const CSS = `
@keyframes ccAskSparkle{
  0%{opacity:0;transform:translateY(0) scale(.5)}
  25%{opacity:.9}
  100%{opacity:0;transform:translateY(-100vh) scale(.3)}
}
.cc-ask-pill{display:flex;align-items:center;gap:.5em;background:#fff;border-radius:999px;padding:.3em .35em .3em .9em;flex:1 1 220px;min-width:0;max-width:560px}
.cc-ask-pill input{flex:1;min-width:0;border:0 !important;outline:0 !important;box-shadow:none !important;background:transparent !important;color:#111;font:inherit;font-size:.9em;padding:0}
/* Centered in the header on wide screens (owner 12/2); on narrow ones it just fills the gap. */
@media (min-width:1100px){.cc-ask-pill{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,40vw);max-width:none;flex:none}}
.cc-ask-pill input::placeholder{color:#6b7280}
.cc-ask-pill:focus-within{box-shadow:0 0 0 2px #EC4899}
.cc-ask-go{border:0;border-radius:999px;background:#EC4899;color:#fff;width:2em;height:2em;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}
.cc-ask-go:disabled{opacity:.45;cursor:default}
.cc-ask-panel{color:#fff;font-size:15px;line-height:1.5}
.cc-ask-panel *{box-sizing:border-box}
.cc-ask-q{align-self:flex-end;max-width:90%;background:rgba(0,0,0,.35);border-radius:14px 14px 4px 14px;padding:.55em .85em;font-weight:600;overflow-wrap:anywhere}
.cc-ask-a{text-shadow:0 1px 2px rgba(0,0,0,.25)}
.cc-ask-a p{margin:0 0 .5em;overflow-wrap:anywhere}
.cc-ask-a ul{margin:0 0 .5em;padding-left:1.2em}
.cc-ask-tbl{overflow-x:auto;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.15);border-radius:10px;margin:.4em 0}
.cc-ask-tbl table{border-collapse:collapse;width:100%;font-size:13px;text-shadow:none}
.cc-ask-tbl th,.cc-ask-tbl td{padding:.4em .65em;text-align:left;white-space:nowrap;border-bottom:1px solid rgba(255,255,255,.1)}
.cc-ask-tbl th{font-weight:700;background:rgba(0,0,0,.25)}
.cc-ask-tbl tr:last-child td{border-bottom:0}
.cc-ask-cap{font-size:12px;font-weight:700;margin:.6em 0 0;opacity:.95}
.cc-ask-how summary{cursor:pointer;font-size:12px;font-weight:600;opacity:.9;margin-top:.4em}
.cc-ask-how pre{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px;background:rgba(0,0,0,.4);border-radius:8px;padding:.6em .7em;margin:.4em 0 0;overflow-x:auto;white-space:pre-wrap;word-break:break-word;text-shadow:none}
.cc-ask-btn{border:0;border-radius:999px;background:rgba(0,0,0,.3);color:#fff;font:inherit;font-size:13px;font-weight:600;padding:.4em .9em;cursor:pointer}
.cc-ask-btn:hover{background:rgba(0,0,0,.45)}
.cc-ask-foot{display:flex;gap:.5em;align-items:center;background:#fff;border-radius:999px;padding:.3em .35em .3em 1em}
.cc-ask-foot input{flex:1;min-width:0;border:0 !important;outline:0 !important;box-shadow:none !important;background:transparent !important;padding:0;color:#111;font:inherit;font-size:15px}
`

function inline(text: string, key: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4
      ? <strong key={`${key}${i}`}>{part.slice(2, -2)}</strong>
      : <React.Fragment key={`${key}${i}`}>{part}</React.Fragment>
  )
}

/** Minimal safe renderer: **bold**, "- " bullets, blank-line paragraphs. No HTML. */
function Formatted({ text }: { text: string }) {
  const out: React.ReactNode[] = []
  let bullets: string[] = []
  const flush = (k: number) => {
    if (bullets.length) {
      out.push(<ul key={`u${k}`}>{bullets.map((b, i) => <li key={i}>{inline(b, `b${k}-${i}`)}</li>)}</ul>)
      bullets = []
    }
  }
  text.split('\n').forEach((line, i) => {
    const m = line.match(/^\s*- (.*)$/)
    if (m) { bullets.push(m[1]); return }
    flush(i)
    if (line.trim()) out.push(<p key={`p${i}`}>{inline(line, `l${i}`)}</p>)
  })
  flush(text.split('\n').length)
  return <>{out}</>
}

function AnswerTable({ t }: { t: AskTable }) {
  return (
    <>
      {t.title && <div className="cc-ask-cap">{t.title}</div>}
      <div className="cc-ask-tbl">
        <table>
          <thead><tr>{t.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j}>{c === null || c === undefined ? '' : String(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default function CcAskPanel() {
  const [text, setText] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [open, setOpen] = useState(false)
  const [thread, setThread] = useState<Turn[]>([])
  const [elapsed, setElapsed] = useState(0)
  const reqId = useRef(0)
  const threadRef = useRef<Turn[]>([])
  const bodyRef = useRef<HTMLDivElement>(null)
  const followRef = useRef<HTMLInputElement>(null)
  const startedAt = useRef(0)

  const busy = thread.some(t => t.pending)

  const setBoth = (next: Turn[]) => { threadRef.current = next; setThread(next) }

  const ask = useCallback(async (question: string) => {
    const q = question.trim()
    if (!q) return
    const id = ++reqId.current
    const history = threadRef.current
      .filter(t => !t.pending && !t.error && t.a)
      .slice(-5)
      .map(t => ({ q: t.q, a: t.a as string }))
    startedAt.current = Date.now()
    setElapsed(0)
    setBoth([...threadRef.current.filter(t => !t.pending), { id, q, pending: true }])
    setOpen(true)
    const finish = (patch: Partial<Turn>) => {
      if (id !== reqId.current) return // stale: a newer question was sent
      setBoth(threadRef.current.map(t => (t.id === id ? { ...t, pending: false, ...patch } : t)))
    }
    const patch = (p: Partial<Turn>) => {
      if (id !== reqId.current) return
      setBoth(threadRef.current.map(t => (t.id === id ? { ...t, ...p } : t)))
    }
    try {
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history }),
      }
      // Streamed (owner 12/15: faster): what it's looking up, then the answer
      // as it's written. Falls back to the one-shot endpoint if the server
      // doesn't have the stream yet.
      const rs = await fetchWithAuth(`${API_URL}/api/admin/command-center/ask/stream`, init, ASK_TIMEOUT_MS)
      if (rs.ok && rs.body) {
        const reader = rs.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        let live = ''
        let ended = false
        while (!ended) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let cut
          while ((cut = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, cut)
            buf = buf.slice(cut + 2)
            const line = chunk.split('\n').find(l => l.startsWith('data:'))
            if (!line) continue
            let ev: any
            try { ev = JSON.parse(line.slice(5)) } catch { continue }
            if (ev.type === 'status') patch({ status: ev.text })
            else if (ev.type === 'text') { live += ev.text; patch({ live }) }
            else if (ev.type === 'reset') { live = ''; patch({ live: '' }) }
            else if (ev.type === 'error') { finish({ error: ev.error || 'Request failed' }); ended = true }
            else if (ev.type === 'done') {
              finish({ a: ev.answer || '', tables: ev.tables || [], queries: ev.queries || [], ms: ev.ms, live: undefined, status: undefined })
              ended = true
            }
          }
        }
        if (!ended) finish({ error: 'The answer was cut off. Please ask again.' })
        return
      }
      if (rs.status !== 404 && rs.status !== 405) {
        const j = await rs.json().catch(() => ({} as any))
        finish({ error: j.error || j.detail || `Request failed (${rs.status})` })
        return
      }
      const r = await fetchWithAuth(`${API_URL}/api/admin/command-center/ask`, init, ASK_TIMEOUT_MS)
      const j = await r.json().catch(() => ({} as any))
      if (!r.ok || j.error) {
        finish({ error: j.error || j.detail || `Request failed (${r.status})` })
        return
      }
      finish({ a: j.answer || '', tables: j.tables || [], queries: j.queries || [], ms: j.ms })
    } catch (e: any) {
      finish({ error: e?.name === 'AbortError'
        ? 'No answer after 3 minutes. Please ask again.'
        : (e?.message || 'Request failed') })
    }
  }, [])

  // Elapsed-seconds counter while waiting.
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 500)
    return () => clearInterval(t)
  }, [busy])

  // Esc closes.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // Keep the newest turn in view.
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [thread, elapsed === 0])

  const submitTop = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const q = text
    setText('')
    ask(q)
  }
  const submitFollow = (e: React.FormEvent) => {
    e.preventDefault()
    if (!followUp.trim() || busy) return
    const q = followUp
    setFollowUp('')
    ask(q)
  }
  const reset = () => {
    reqId.current++ // drop any in-flight response
    setBoth([])
    setFollowUp('')
    setTimeout(() => followRef.current?.focus(), 0)
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <form className="cc-ask-pill" onSubmit={submitTop} role="search">
        <Search size={16} color="#6b7280" aria-hidden />
        <input
          className="gg-bare-input"
          type="text"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Ask anything about customers, sign-ups, plans…"
          aria-label="Ask a question about the business"
          maxLength={500}
        />
        <button type="submit" className="cc-ask-go" disabled={!text.trim()} aria-label="Ask">
          <Send size={14} />
        </button>
      </form>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="bd"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setOpen(false)}
              style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(2px)' }}
            />
            <motion.div
              key="panel"
              className="cc-ask-panel"
              role="dialog" aria-label="Answer"
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 240 }}
              style={{
                position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 901,
                width: '100%', maxWidth: 480, borderTopLeftRadius: 24, borderBottomLeftRadius: 24,
                boxShadow: '-14px 0 50px rgba(0,0,0,.6)', display: 'flex', flexDirection: 'column', overflow: 'hidden',
                // Same gradient as the Goat Search "Goat Analysis" panel (MapChatPanel.tsx).
                background: 'linear-gradient(155deg, #F58CDE 0%, #EC4899 18%, #7B2455 55%, #2a0a1c 100%)',
              }}
            >
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
                {[10, 22, 34, 46, 58, 70, 82, 94].map((leftPct, i) => (
                  <div key={i} style={{
                    position: 'absolute', left: `${leftPct}%`, bottom: -10, width: 6, height: 6,
                    background: 'rgba(255,255,255,.85)', borderRadius: '50%', boxShadow: '0 0 12px rgba(255,255,255,.7)',
                    animation: 'ccAskSparkle 4.5s ease-in infinite', animationDelay: `${i * 0.5}s`, opacity: 0,
                  }} />
                ))}
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '24px 24px 12px' }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 800, lineHeight: 1.15, textShadow: '0 1px 2px rgba(0,0,0,.25)' }}>Ask Goat</h3>
                  <p style={{ margin: '4px 0 0', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.18em', fontWeight: 700, opacity: .85 }}>Command Center</p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                  {thread.length > 0 && <button type="button" className="cc-ask-btn" onClick={reset}>New question</button>}
                  <button type="button" onClick={() => setOpen(false)} aria-label="Close"
                    style={{ width: 36, height: 36, borderRadius: '50%', border: 0, background: 'rgba(0,0,0,.3)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div ref={bodyRef} style={{ position: 'relative', flex: 1, overflowY: 'auto', padding: '4px 24px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {thread.length === 0 && (
                  <p style={{ opacity: .9 }}>Ask a question about customers, sign-ups, plans or growth.</p>
                )}
                {thread.map(t => (
                  <div key={t.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="cc-ask-q">{t.q}</div>
                    {t.pending ? (
                      <div className="cc-ask-a" aria-live="polite">
                        {t.live ? <Formatted text={t.live} /> : null}
                        <div style={{ opacity: .85, fontSize: 13 }}>{t.status || 'Thinking'}… {elapsed}s</div>
                      </div>
                    ) : t.error ? (
                      <div className="cc-ask-a" style={{ background: 'rgba(0,0,0,.35)', borderRadius: 10, padding: '.6em .8em' }}>
                        Something went wrong: {t.error}
                      </div>
                    ) : (
                      <div className="cc-ask-a">
                        <Formatted text={t.a || ''} />
                        {(t.tables || []).map((tb, i) => <AnswerTable key={i} t={tb} />)}
                        {(t.queries || []).length > 0 && (
                          <details className="cc-ask-how">
                            <summary>How I found this</summary>
                            <pre>{(t.queries || []).join('\n\n')}</pre>
                          </details>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={submitFollow} style={{ position: 'relative', padding: '8px 24px 22px' }}>
                <div className="cc-ask-foot">
                  <input
                    ref={followRef}
                    className="gg-bare-input"
                    type="text"
                    value={followUp}
                    onChange={e => setFollowUp(e.target.value)}
                    placeholder={thread.length ? 'Ask a follow-up…' : 'Ask a question…'}
                    aria-label="Follow-up question"
                    maxLength={500}
                  />
                  <button type="submit" className="cc-ask-go" disabled={!followUp.trim() || busy} aria-label="Send">
                    <Send size={14} />
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
