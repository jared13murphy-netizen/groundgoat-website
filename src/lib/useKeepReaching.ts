// lib/keepReaching for a page: `note` is the calm line while it waits.
// Sending again, stop(), or leaving the page ends the one before it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { startReaching, type KeepReachingOpts } from './keepReaching'

export function useKeepReaching(apiUrl: string) {
  const [note, setNote] = useState('')
  const current = useRef<{ stop: () => void; waiting: boolean } | null>(null)
  useEffect(() => () => { current.current?.stop(); current.current = null }, [])

  const send = useCallback(async (path: string, init: RequestInit, opts: Omit<KeepReachingOpts, 'onWaiting'>): Promise<Response> => {
    current.current?.stop()
    setNote('')
    const me = { stop: () => {}, waiting: false }
    current.current = me
    const job = startReaching(apiUrl, path, init, {
      ...opts,
      onWaiting: (line) => { if (current.current === me) { me.waiting = true; setNote(line) } },
    })
    me.stop = job.stop
    try {
      return await job.answer
    } finally {
      if (current.current === me) { current.current = null; setNote('') }
    }
  }, [apiUrl])

  /** The person changed what they typed: a WAITING request is over.
   *  True when one was, so the page can give the button back. */
  const stop = useCallback((): boolean => {
    if (!current.current?.waiting) return false
    current.current.stop()
    current.current = null
    setNote('')
    return true
  }, [])

  return { send, stop, note }
}
