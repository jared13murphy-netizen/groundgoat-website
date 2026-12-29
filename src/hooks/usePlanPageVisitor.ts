'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import { TRIAL_WAIT_ATTR, fetchTrialResume, hasPlanOn, readTrialEligible, type PlanPageVisitor } from '@/lib/trialCopy'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const WAIT_MS = 8000
// React 18 warns about a layout effect on the server, where it does nothing.
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Does the signed-in visitor of a plan page have a plan, or a used trial (12/28)?
 *  Signed out: nothing is asked. No answer (a failed or slow read): neither
 *  "free" nor "charged today" is said. */
export function usePlanPageVisitor(): PlanPageVisitor {
  const [visitor, setVisitor] = useState<PlanPageVisitor>(null)
  useBeforePaint(() => {
    const token = safeStorage.get('auth_token')
    if (!token) return
    let live = true
    const done = (v: PlanPageVisitor) => { if (live) { live = false; clearTimeout(slow); setVisitor(v) } }
    const slow = setTimeout(() => done('plan on'), WAIT_MS)
    setVisitor('checking')
    fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r): Promise<PlanPageVisitor> => {
        if (r.status === 401) return null   // the sign-in has ended: signed out
        if (!r.ok) return 'plan on'
        const me = await r.json()
        if (hasPlanOn(me)) return 'plan on'
        const resume = await fetchTrialResume(API_URL, token)
        if (hasPlanOn(me, resume)) return 'plan on'
        return readTrialEligible(me) === false ? { resume } : null
      })
      .catch((): PlanPageVisitor => 'plan on')
      .then(done)
    return () => { live = false; clearTimeout(slow) }
  }, [])
  // The words and their showing change in the same paint.
  useBeforePaint(() => {
    document.documentElement.toggleAttribute(TRIAL_WAIT_ATTR, visitor === 'checking')
    return () => document.documentElement.removeAttribute(TRIAL_WAIT_ATTR)
  }, [visitor])
  return visitor
}
