'use client'

import { useEffect, useState } from 'react'
import { fetchTrialResume, readTrialEligible, type PlanPageVisitor } from '@/lib/trialCopy'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** Has the signed-in visitor of a plan page used the free trial (12/28)?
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
      .then(async me => (readTrialEligible(me) === false ? { resume: await fetchTrialResume(API_URL, token) } : null))
      .catch(() => null)
      .then(v => { if (live) setVisitor(v) })
    return () => { live = false }
  }, [])
  return visitor
}
