'use client'
import { useEffect, useRef, useState } from 'react'
import { setUnsavedWork, SIGNIN_ENDED_EVENT } from './unsavedWork'

/** While `on`, nothing takes this page away on its own (lib/unsavedWork). */
export function useUnsavedWork(on: boolean): void {
  const owner = useRef({})
  useEffect(() => {
    const o = owner.current
    setUnsavedWork(o, on)
    return () => setUnsavedWork(o, false)
  }, [on])
}

/** True once the sign-in ended while this page stayed open; false again as
 *  soon as somebody signs in on another tab (every call reads the sign-in
 *  fresh, so saving works again at once). */
export function useSignInEnded(): boolean {
  const [ended, setEnded] = useState(false)
  useEffect(() => {
    const look = () => { try { setEnded(!localStorage.getItem('auth_token')) } catch { /* storage blocked */ } }
    window.addEventListener(SIGNIN_ENDED_EVENT, look)
    window.addEventListener('storage', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.removeEventListener(SIGNIN_ENDED_EVENT, look)
      window.removeEventListener('storage', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  return ended
}
