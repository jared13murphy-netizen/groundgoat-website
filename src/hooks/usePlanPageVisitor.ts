'use client'

import { useEffect, useState } from 'react'
import { fetchTrialResume, hasPlanOn, readTrialEligible, type PlanPageVisitor } from '@/lib/trialCopy'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** Does the signed-in visitor of a plan page have a plan, or a used trial (12/28)?
 *  Signed out: nothing is asked. A failed read leaves the page as it is. */
export function usePlanPageVisitor(): PlanPageVisitor {
  const [visitor, setVisitor] = useState<PlanPageVisitor>(null)
  useEffect(() => {
    const token = safeStorage.get('auth_token')
    if (!token) return
    let live = true
    setVisitor('checking')
    fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(async (me): Promise<PlanPageVisitor> => {
        if (!me) return null
        if (hasPlanOn(me)) return 'plan on'
        const resume = await fetchTrialResume(API_URL, token)
        if (hasPlanOn(me, resume)) return 'plan on'
        return readTrialEligible(me) === false ? { resume } : null
      })
      .catch(() => null)
      .then(v => { if (live) setVisitor(v) })
    return () => { live = false }
  }, [])
  return visitor
}
