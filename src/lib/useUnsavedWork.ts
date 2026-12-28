'use client'
import { useEffect, useRef } from 'react'
import { setUnsavedWork } from './unsavedWork'

/** While `on`, nothing takes this page away on its own (lib/unsavedWork). */
export function useUnsavedWork(on: boolean): void {
  const owner = useRef({})
  useEffect(() => {
    const o = owner.current
    setUnsavedWork(o, on)
    return () => setUnsavedWork(o, false)
  }, [on])
}
