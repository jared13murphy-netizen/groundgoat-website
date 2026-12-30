'use client'

import { useState, useEffect, Suspense, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, ArrowLeft, ArrowRight, Eye, EyeOff, MapPin, ChevronDown, X, Loader2, Building2, Users, Plus, Mail } from 'lucide-react'
import { US_STATES, getCountiesForState, getStateAbbreviation, getStateFullName } from '@/data/counties'
import { parseApiError } from '@/lib/parseApiError'
import { keepTrying, sendCheckout, sendOnce, askAgainIfBusy, askAgainIfGateway, isStopped, STILL_CONNECTING, WAITING_FOR_CONNECTION } from '@/lib/keepTrying'
import { CustomerMessage, paymentErrorText, reportPaymentError } from '@/lib/paymentError'
import { PRICING, MAX_STATES, formatPrice, planTotal, cycleUnit, planFeatures } from '@/config/pricing'
import { usePlanSwitch } from '@/hooks/usePlanSwitch'
import { firmLines, firmTotal, firmPaidUsers, money, statePlanPriceNote, plansGate, plansRetryWaitMs, PLANS_RETRY_DELAYS_MS } from '@/lib/planSwitch'
import { isUsPhone } from '@/lib/usPhone'
import { PROMISE_BROKEN_TEXT, fetchTrialResume, hasPlanOn, promiseBroken, readTrialEligible, signupTrialEligible, trialCopy, type TrialResume } from '@/lib/trialCopy'
import { WhatIsGroundGoatButton } from '@/components/PromoVideo'
import NeighborStatesUpsell from '@/components/NeighborStatesUpsell'
import { trackCompleteRegistration } from '@/lib/metaPixel'
import { trackGoogleSignUp, adClickForSignup } from '@/lib/googleTags'
import { firstTouchForSignup } from '@/lib/firstTouch'
import { firmWebsiteProblem, firmPhoneProblem } from '@/lib/firmWebsite'
import { signupPlanParam, signupStartStep } from '@/lib/planParam'
import { homeStateCode } from '@/lib/homeState'
import { funnelEvent } from '@/lib/funnelEvent'
import { appOrigin } from '@/lib/appOrigin'
import { planStepBack, signinErrorText, EMAIL_HAS_ACCOUNT } from '@/lib/signinRoute'
import { useKeepReaching } from '@/lib/useKeepReaching'
import { saveResume, loadResume, clearResume, REFERRAL_KEY, verificationLapsed, urlCycle, followChoice, codeScreenDetail, cleanCode, STATUS_POLL_MS, sentAtFrom, resendWaitSeconds } from '@/lib/signupResume'
import { safeStorage } from '@/lib/safeStorage'
import { emailSuggestion } from '@/lib/emailTypo'

const TOO_MANY_TRIES = 'Too many tries. This opens again within a minute.'
const SIGNUP_ENDED_FRESH = 'That sign-up ended before it was finished. Your email is still here. Choose a password and a new code goes out.'
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'


// VALID_STATES now imported from @/data/counties as US_STATES

// Max additional firm seats available self-serve on today's firm price
// (3 included + 7 = 10 total). No limit with per-user pricing (CONTRACT §7).
const MAX_ADDITIONAL_SEATS = PRICING.firm.maxUsers - PRICING.firm.includedUsers

// Basic/Premium bill monthly or annually (owner 2026-11-06): a first-state
// price plus a lower price per additional state — or one price for every
// state once the server's nationwide switch is ON. Firm is annual only on
// today's price; monthly or annual per user once per-user pricing is ON.
const PLANS = {
  basic_state: {
    name: PRICING.basic_state.name,
    monthly: PRICING.basic_state.monthly,
    annual: PRICING.basic_state.annual,
    description: PRICING.basic_state.description,
    features: PRICING.basic_state.features,
    trialDays: PRICING.basic_state.trialDays,
    trialLabel: PRICING.basic_state.trialLabel,
  },
  premium_state: {
    name: PRICING.premium_state.name,
    monthly: PRICING.premium_state.monthly,
    annual: PRICING.premium_state.annual,
    description: PRICING.premium_state.description,
    features: PRICING.premium_state.features,
    trialDays: PRICING.premium_state.trialDays,
    trialLabel: PRICING.premium_state.trialLabel,
  },
  firm: {
    name: PRICING.firm.name,
    basePrice: PRICING.firm.annualBase,
    additionalUserPrice: PRICING.firm.annualPerAdditionalUser,
    description: PRICING.firm.description,
    features: PRICING.firm.features,
    trialDays: PRICING.firm.trialDays,
    trialLabel: PRICING.firm.trialLabel,
  },
}

interface SelectedArea {
  state: string
}

interface TeamMember {
  email: string
  firstName: string
  lastName: string
  phone: string
}

const NO_FIRM = {
  firmName: '',
  firmWebsite: '',
  firmPhone: '',
  firmAddress: '',
  firmCity: '',
  firmState: '',
  firmZip: '',
  firmLogo: '',  // data URL of the picture chosen on the form (optional)
}
const NO_MEMBER: TeamMember = { email: '', firstName: '', lastName: '', phone: '' }

// The browser's own replaceState: Next's would count as a navigation and
// scroll the page to the top (ScrollToTopOnNav).
const setAddress = (href: string) =>
  History.prototype.replaceState.call(window.history, window.history.state, '', href)

const dropRefFromAddress = () => {
  const u = new URL(window.location.href)
  if (!u.searchParams.has('ref')) return
  u.searchParams.delete('ref')
  setAddress(u.toString())
}

interface ReferrerInfo {
  first_name: string
  account_type: string
}

function SignUpContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  // ?plan= accepts basic / premium / firm / management_firm too; anything
  // unknown falls back to the plan picker (lib/planParam), never a crash.
  const urlPlan = signupPlanParam(searchParams.get('plan'))
  const initialPlan: keyof typeof PLANS = urlPlan || 'basic_state'
  const initialStep = signupStartStep(searchParams.get('step'), urlPlan, searchParams.get('plan'))
  const cancelled = searchParams.get('cancelled') === 'true'
  // Capture referral code from URL, persist in localStorage so it survives page navigation.
  // Once a page load, not on every render: a finished sign-up forgets it (12/28).
  const [referralCode, setReferralCode] = useState<string | null>(() => {
    const urlRef = searchParams.get('ref')
    if (urlRef) safeStorage.set(REFERRAL_KEY, urlRef)
    return urlRef || safeStorage.get(REFERRAL_KEY)
  })
  
  const [step, setStep] = useState(initialStep)

  // The server's plan switches (CONTRACT §1). Nationwide: no States step,
  // one plan for every state, checkout sends the home state. Firm per-user:
  // a cycle choice, the server's per-user prices, no user limit.
  const planSwitch = usePlanSwitch()
  const nationwide = planSwitch.nationwide
  // The price list carries the switch. If it cannot be read (and this browser
  // has no earlier answer), sign-up never guesses "switch off": it keeps
  // asking by itself, and says so after a few quick tries — no state picker,
  // no checkout meanwhile.
  const [plansAsks, setPlansAsks] = useState(0)
  const gate = plansGate(planSwitch.ready, planSwitch.known, Math.max(0, PLANS_RETRY_DELAYS_MS.length - plansAsks))
  const reloadPlans = planSwitch.reload
  useEffect(() => {
    if (!planSwitch.ready || planSwitch.known) return
    let cancelled = false
    const t = window.setTimeout(() => {
      reloadPlans().finally(() => { if (!cancelled) setPlansAsks((n) => n + 1) })
    }, plansRetryWaitMs(plansAsks))
    return () => { cancelled = true; window.clearTimeout(t) }
  }, [planSwitch.ready, planSwitch.known, plansAsks, reloadPlans])
  const firmPricing = planSwitch.firm
  const firmPerUser = firmPricing.perUser
  // Signed in already with no account details on this form (sent here from
  // /signin, the app, a reminder email): the plan step's Back must not
  // return to the account form, which then fails with "already registered"
  // (12/20). Read after mount (localStorage), never during the first render.
  const [hasSession, setHasSession] = useState(false)
  // Still on this page: a wait for the connection never acts after leaving.
  const onPage = useRef(true)
  useEffect(() => { onPage.current = true; return () => { onPage.current = false } }, [])
  // The code requests wait and finish on their own; typing something else ends the wait.
  const { send, stop, note: sendNote } = useKeepReaching(API_URL)
  const stopWaiting = () => { const was = stop(); if (was) setLoading(false); return was }
  const heldUntilOnline = { alive: () => onPage.current, onWaiting: (_n: number, offline: boolean) => setError(offline ? WAITING_FOR_CONNECTION : STILL_CONNECTING) }
  useEffect(() => {
    try { setHasSession(!!localStorage.getItem('auth_token')) } catch { setHasSession(false) }
  }, [step])
  // Signed in already (sent here from /signin or "Choose a Plan"): the home
  // state on their profile, for a nationwide checkout.
  const [profileHomeState, setProfileHomeState] = useState<string | null>(null)
  // Only when neither the form nor the profile has one.
  const [pickedHomeState, setPickedHomeState] = useState('')
  const [showHomePick, setShowHomePick] = useState(false)
  // ...and its county (owner 12/17: home state AND county are required);
  // both are saved to the profile (PATCH /api/auth/me) before checkout.
  const [pickedHomeCounty, setPickedHomeCounty] = useState('')
  const [pickedCounties, setPickedCounties] = useState<string[]>([])
  useEffect(() => {
    setPickedHomeCounty('')
    if (!pickedHomeState) { setPickedCounties([]); return }
    setPickedCounties(getCountiesForState(pickedHomeState))
    let live = true
    fetch(`${API_URL}/api/geo/counties?state=${encodeURIComponent(getStateAbbreviation(pickedHomeState))}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (live && d?.counties?.length) setPickedCounties(d.counties) })
      .catch(() => {})
    return () => { live = false }
  }, [pickedHomeState])
  // Signed in: /me, for the home state above and whether this person still
  // gets the free trial (`trial_eligible`; missing on older servers).
  const [meForTrial, setMeForTrial] = useState<unknown>(null)
  // The sign-up code check's answer (owner 12/24: one free trial per person).
  const [verifyForTrial, setVerifyForTrial] = useState<unknown>(null)
  // True once the signed-in profile has answered (or there is none to ask).
  const [meChecked, setMeChecked] = useState(false)
  const madeSession = useRef<string | null>(null)   // the auth token this page stored
  // Signed in with the trial used: free days left (owner 12/27)?
  const [trialResume, setTrialResume] = useState<TrialResume | null>(null)
  useEffect(() => {
    if (step < 2 || meForTrial) return
    const token = typeof window !== 'undefined' ? safeStorage.get('auth_token') : null
    if (!token) { setMeChecked(true); return }
    let live = true
    let leaving = false
    const slow = setTimeout(() => { if (live) setMeChecked(true) }, 8000)
    fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(async me => {
        if (!live || !me) return
        const resume = hasPlanOn(me) ? null : await fetchTrialResume(API_URL, token)
        if (!live) return
        // A plan is on (their own, a firm's, a firm seat, or a cancelled trial
        // still running): the Subscription page, never a second plan (12/28).
        // Not while signing up another email here. A free Basic account may
        // still buy Premium on this step.
        if ((resume?.how === 'resume' && me.free_account !== 'basic_state')
            || (!formData.email.trim() && me.free_account !== 'basic_state' && me.free_account !== 'premium_state' && hasPlanOn(me, resume))) {
          leaving = true
          router.replace('/account/subscription')
          return
        }
        setTrialResume(resume)
        // Free account (owner 12/17): Premium has nothing to buy; Basic may
        // only buy Premium (the server refuses anything else).
        if (me?.free_account === 'premium_state') { router.replace('/account'); return }
        if (me?.free_account === 'basic_state') setSelectedPlan('premium_state')
        setMeForTrial(me)
        if (formData.email.trim()) return
        // "IA" or, on older accounts, "Iowa" — both are a home state.
        const hs = homeStateCode(me?.home_state)
        if (hs) setProfileHomeState(hs)
      })
      .catch(() => {})
      .finally(() => { clearTimeout(slow); if (live && !leaving) setMeChecked(true) })
    return () => { live = false; clearTimeout(slow) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  // Every step change starts at the top of the page. Without this, advancing
  // to "Select Your States" left the user scrolled at the bottom, below the
  // card they were meant to act on (owner, 2026-07-31).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [step])
  const [selectedPlan, setSelectedPlan] = useState(initialPlan)
  // ?cycle=monthly from the homepage pricing cards; annual otherwise.
  // Monthly is what we promote (owner 11/11); annual only when a pricing card asked for it.
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(searchParams.get('cycle') === 'annual' ? 'annual' : 'monthly')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(cancelled ? 'Payment was cancelled.' : '')

  // Stripe sent the person back without paying: record the drop-off so the
  // admin user page shows it (the account already exists at this point).
  useEffect(() => {
    if (!cancelled) return
    const token = typeof window !== 'undefined' ? safeStorage.get('auth_token') : null
    if (!token) return
    // Their account already exists and they are signed in: go back to the
    // plan step (checkout reuses the session there). Step 1 would make them
    // re-enter details and fail with "This email is already registered".
    setStep(2)
    fetch(`${API_URL}/api/signup-events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ step: 'stripe_checkout', status: 'cancelled', source: 'website', error_message: 'came back from the payment page without paying' }),
    }).catch(() => {})
  }, [cancelled])
  const [verificationToken, setVerificationToken] = useState<string | null>(null)
  
  // Referral state
  const [referrerInfo, setReferrerInfo] = useState<ReferrerInfo | null>(null)
  
  // Verification code state
  const [verificationCode, setVerificationCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  // Resend opens 60 s after the last send (kept with the sign-up, so a reload
  // counts on, from the same time). Each tick also follows the clock, for a
  // tab whose timers the phone slowed down.
  const [resendCountdown, setResendCountdown] = useState(0)
  const lastSent = useRef<number | null>(null)
  const startWait = (sentAt: number | null) => {
    lastSent.current = sentAt
    setResendCountdown(resendWaitSeconds(sentAt))
  }
  const codeInputRef = useRef<HTMLInputElement | null>(null)
  // 12/21: the code step survives a reload. send-code's resume token (kept
  // with the email in this browser, lib/signupResume) lets the page come back
  // to the code box, re-send without the password, and hear when the
  // email's link was tapped. `codeResumed` = this page load came back to it.
  const [resumeToken, setResumeToken] = useState<string | null>(null)
  const [codeResumed, setCodeResumed] = useState(false)
  // Correcting the address on the code screen (null = the field is closed),
  // and whether the mail service could not deliver to it.
  const [newEmail, setNewEmail] = useState<string | null>(null)
  const [undeliverable, setUndeliverable] = useState(false)
  const changingEmail = useRef(false)
  // A county to put back once its state's county list has loaded (the
  // state change below empties the county).
  const pendingHomeCounty = useRef<string | null>(null)
  
  // Territory selection state
  const [availableStates, setAvailableStates] = useState<string[]>([])
  const [loadingStates, setLoadingStates] = useState(false)
  const [selectedAreas, setSelectedAreas] = useState<SelectedArea[]>([])
  const [showStateDropdown, setShowStateDropdown] = useState(false)
  
  // Firm-specific state
  const [firmData, setFirmData] = useState(NO_FIRM)
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([])
  const [newMember, setNewMember] = useState<TeamMember>(NO_MEMBER)
  const [additionalSeats, setAdditionalSeats] = useState(0)
  const [showAddMember, setShowAddMember] = useState(false)
  const [promoCode, setPromoCode] = useState('')
  const [promoValidation, setPromoValidation] = useState<{
    valid: boolean; discount_type?: string; discount_value?: number; description?: string; error?: string
  } | null>(null)
  const [validatingPromo, setValidatingPromo] = useState(false)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false)

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    homeState: '',
    homeCounty: '',
  })

  // Home location dropdowns
  const [homeCounties, setHomeCounties] = useState<string[]>([])
  const [showHomeStateDropdown, setShowHomeStateDropdown] = useState(false)
  const [showHomeCountyDropdown, setShowHomeCountyDropdown] = useState(false)

  // Validate referral code on mount
  useEffect(() => {
    if (referralCode) {
      validateReferralCode(referralCode)
    } else {
      setReferrerInfo(null)
    }
  }, [referralCode])

  const validateReferralCode = async (code: string) => {
    try {
      const response = await fetch(`${API_URL}/api/referral/validate/${code}`)
      if (response.ok) {
        const data = await response.json()
        if (data.valid && data.referrer) {
          setReferrerInfo(data.referrer)
        }
      }
    } catch (err) {
      console.error('Failed to validate referral code:', err)
    }
  }

  // Resend countdown timer
  useEffect(() => {
    if (resendCountdown > 0) {
      const timer = setTimeout(() => setResendCountdown(Math.min(resendCountdown - 1, resendWaitSeconds(lastSent.current))), 1000)
      return () => clearTimeout(timer)
    }
  }, [resendCountdown])

  useEffect(() => {
    fetchAvailableStates()
  }, [])

  // Load counties for home location when home state changes
  useEffect(() => {
    if (formData.homeState) {
      // The built-in copy shows at once; the server's county table (the one
      // source, GET /api/geo/counties) replaces it the moment it answers.
      const state = formData.homeState
      setHomeCounties(getCountiesForState(state))
      const keep = pendingHomeCounty.current
      pendingHomeCounty.current = null
      setFormData(prev => ({ ...prev, homeCounty: keep || '' }))
      let live = true
      fetch(`${API_URL}/api/geo/counties?state=${encodeURIComponent(getStateAbbreviation(state))}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (live && d?.counties?.length) setHomeCounties(d.counties) })
        .catch(() => {})
      return () => { live = false }
    } else {
      setHomeCounties([])
    }
  }, [formData.homeState])

  const fetchAvailableStates = () => {
    setLoadingStates(true)
    // Use local county data for consistency with listings
    setAvailableStates(US_STATES)
    setLoadingStates(false)
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
    setError('')
    stopWaiting()
  }

  const [firmLogoError, setFirmLogoError] = useState('')
  const handleFirmLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setFirmLogoError('')
    if (!file) return
    if (!file.type.startsWith('image/')) { setFirmLogoError('Please choose a picture file (PNG or JPG).'); return }
    if (file.size > 5 * 1024 * 1024) { setFirmLogoError('Logo must be under 5 MB.'); return }
    const reader = new FileReader()
    reader.onload = () => setFirmData(prev => ({ ...prev, firmLogo: String(reader.result || '') }))
    reader.readAsDataURL(file)
  }

  const handleFirmInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFirmData({ ...firmData, [e.target.name]: e.target.value })
    setError('')
    // Once a box has shown a problem, re-check it as the person types so the
    // message clears the moment it is right.
    const name = e.target.name
    if ((name === 'firmWebsite' || name === 'firmPhone') && firmFieldErrors[name]) {
      checkFirmField(name, e.target.value)
    }
  }

  // Owner 12/13: website + phone checked when the person leaves the box.
  const [firmFieldErrors, setFirmFieldErrors] = useState<{ firmWebsite: string; firmPhone: string }>({ firmWebsite: '', firmPhone: '' })
  const checkFirmField = (name: 'firmWebsite' | 'firmPhone', value: string) => {
    const problem = name === 'firmWebsite' ? firmWebsiteProblem(value) : firmPhoneProblem(value)
    setFirmFieldErrors(prev => ({ ...prev, [name]: problem || '' }))
  }

  const handleNewMemberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewMember({ ...newMember, [e.target.name]: e.target.value })
    setError('')
  }

  const handleCodeChange = (value: string) => {
    setVerificationCode(cleanCode(value))
    setError('')
    return stopWaiting()
  }

  const validateStep1 = () => {
    if (!formData.firstName.trim()) return 'First name is required'
    if (!formData.lastName.trim()) return 'Last name is required'
    if (!formData.phone.trim()) return 'Phone number is required'
    if (!isUsPhone(formData.phone)) return 'Please enter a valid 10-digit phone number'
    if (!formData.email.trim()) return 'Email is required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) return 'Invalid email address'
    if (formData.password.length < 8) return 'Password must be at least 8 characters'
    if (formData.password !== formData.confirmPassword) return 'Passwords do not match'
    if (!formData.homeState) return 'Please select your home state'
    if (!formData.homeCounty) return 'Please select your home county'
    return null
  }

  const validateFirmProfile = () => {
    if (!firmData.firmName.trim()) return 'Company name is required'
    // Owner 12/13: website and phone are required, same rules as the server.
    const siteProblem = firmWebsiteProblem(firmData.firmWebsite)
    const phoneProblem = firmPhoneProblem(firmData.firmPhone)
    if (siteProblem || phoneProblem) {
      setFirmFieldErrors({ firmWebsite: siteProblem || '', firmPhone: phoneProblem || '' })
      return siteProblem || phoneProblem
    }
    if (!firmData.firmAddress.trim()) return 'Company address is required'
    if (!firmData.firmCity.trim()) return 'City is required'
    if (!firmData.firmState) return 'State is required'
    if (!firmData.firmZip.trim()) return 'ZIP code is required'
    if (!/^\d{5}(-\d{4})?$/.test(firmData.firmZip.trim())) return 'Please enter a valid ZIP code'
    return null
  }

  // Nationwide checkout state (CONTRACT §2.5): the home state from this form,
  // else the signed-in profile's, else the one picked on the Confirm step.
  const homeStateAbbr = (() => {
    if (formData.homeState) return getStateAbbreviation(formData.homeState)
    if (profileHomeState) return profileHomeState
    if (pickedHomeState) return getStateAbbreviation(pickedHomeState)
    return ''
  })()
  const homeStateKnown = !!(formData.homeState || profileHomeState)
  // Owner 12/20: the plan-confirm step had no job once every plan
  // covered every state. The plan step goes straight to the card page. The
  // step is kept only for an account with no home state, which is picked there.
  const skipConfirm = nationwide && selectedPlan !== 'firm' && homeStateKnown
  // A signed-in person's home state arrives a moment after the page: until it
  // does, show the same screen with the button waiting, never a different one.
  const profilePending = !formData.homeState && !meChecked
  // Signed in: no plan is offered until it is known whether one is already on.
  const planPending = step === 2 && !meChecked && !formData.email.trim() && typeof window !== 'undefined'
    && !!safeStorage.get('auth_token') && safeStorage.get('auth_token') !== madeSession.current
  const skipConfirmLook = skipConfirm || (nationwide && selectedPlan !== 'firm' && profilePending)

  // Signed in with no home state on the profile: save the one picked here
  // (PATCH /api/auth/me takes home_state + home_county together and checks
  // the county belongs to the state). False = not saved, error shown.
  const saveHomeToProfile = async (): Promise<boolean> => {
    const token = typeof window !== 'undefined' ? safeStorage.get('auth_token') : null
    if (!token) return true // not signed in: step 1 already carries the home county
    try {
      const r = await fetch(`${API_URL}/api/auth/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ home_state: getStateAbbreviation(pickedHomeState), home_county: pickedHomeCounty }),
      })
      if (!r.ok) {
        const d = await r.json().catch(() => ({}))
        setError(typeof d?.detail === 'string' ? d.detail : "Your home state and county didn't save.")
        return false
      }
      setProfileHomeState(getStateAbbreviation(pickedHomeState))
      return true
    } catch {
      setError("Your home state and county didn't save.")
      return false
    }
  }

  const validateStep3 = () => {
    if (selectedPlan === 'firm') return null
    if (nationwide) {
      if (!homeStateAbbr) return 'Please select your home state'
      if (!homeStateKnown && !pickedHomeCounty) return 'Please select your home county'
      return null
    }
    if (selectedAreas.length === 0) return 'Please select at least one state'
    return null
  }

  const addArea = (state: string) => {
    if (selectedAreas.length >= MAX_STATES) {
      setError(`Maximum of ${MAX_STATES} states allowed`)
      return
    }
    const exists = selectedAreas.some(a => a.state === state)
    if (exists) {
      setError('This state is already selected')
      return
    }
    setSelectedAreas([...selectedAreas, { state }])
    setError('')
  }

  // Neighboring-state upsell (owner 11/11): opens once, when the first state
  // is picked; clicks add to this same selection (one checkout).
  const [upsellFor, setUpsellFor] = useState<string | null>(null)
  const upsellShown = useRef(false)
  const pickFirstOrAdd = (state: string) => {
    const first = selectedAreas.length === 0
    addArea(state)
    if (first && !upsellShown.current && selectedPlan !== 'firm') {
      upsellShown.current = true
      setUpsellFor(state)
    }
  }
  const toggleUpsellState = (state: string) => {
    const i = selectedAreas.findIndex(a => a.state === state)
    if (i >= 0) setSelectedAreas(selectedAreas.filter((_, j) => j !== i))
    else addArea(state)
  }
  const upsellPlan = selectedPlan === 'premium_state' ? 'premium_state' : 'basic_state'
  const upsellPriceLabel = `$${formatPrice(PRICING[upsellPlan][billingCycle].additional)}/${billingCycle === 'monthly' ? 'month' : 'year'}`

  const removeArea = (index: number) => {
    setSelectedAreas(selectedAreas.filter((_, i) => i !== index))
  }

  const addTeamMember = async () => {
    if (!newMember.email.trim()) {
      setError('Email is required')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newMember.email)) {
      setError('Invalid email address')
      return
    }
    if (!newMember.firstName.trim()) {
      setError('First name is required')
      return
    }
    if (!newMember.lastName.trim()) {
      setError('Last name is required')
      return
    }
    if (!isUsPhone(newMember.phone)) {
      setError('A 10-digit cell phone number is required for every user')
      return
    }

    if (teamMembers.some(m => m.email.toLowerCase() === newMember.email.toLowerCase())) {
      setError('This team member is already added')
      return
    }
    
    const baseSeats = 3
    const maxMembers = baseSeats - 1 + additionalSeats
    // Per-user pricing: no limit, every member is a paid user.
    if (!firmPerUser && teamMembers.length >= maxMembers) {
      setError(`You've reached your user limit. Add more users to invite more members.`)
      return
    }
    
    setTeamMembers([...teamMembers, newMember])
    setNewMember({ email: '', firstName: '', lastName: '', phone: '' })
    setShowAddMember(false)
    setError('')
  }

  const removeTeamMember = (index: number) => {
    setTeamMembers(teamMembers.filter((_, i) => i !== index))
  }

  // Firm users on the plan: the admin, the members added here, and any
  // extra seats bought now (CONTRACT §7: n = 1 + team + additional seats).
  // Per-user (owner 12/16): the users entered (admin + team members); the
  // 2-user minimum is applied in firmLines. No extra seats bought ahead.
  const firmUsers = firmPaidUsers(teamMembers.length, firmPerUser ? 0 : additionalSeats)

  // What the chosen plan costs per billing cycle. Firm: annual on today's
  // price, else per user for the chosen cycle. Basic / Premium: first state +
  // each additional state, or one price for every state when nationwide.
  const calculatePrice = () => {
    if (selectedPlan === 'firm') {
      if (firmPerUser) return formatPrice(firmTotal(firmUsers, billingCycle, firmPricing), { cents: true })
      const firm = PLANS.firm
      return formatPrice(firm.basePrice + additionalSeats * firm.additionalUserPrice, { cents: true })
    }
    const states = nationwide ? 1 : Math.max(selectedAreas.length, 1)
    return formatPrice(planTotal(selectedPlan as 'basic_state' | 'premium_state', billingCycle, states), { cents: true })
  }

  const getTotalSteps = () => {
    if (selectedPlan === 'firm') {
      return 5
    }
    return skipConfirmLook ? 3 : 4
  }

  // Trial wording follows the server (lib/trialCopy): used the trial -> the
  // card is charged today, with the amount; unknown -> today's wording.
  // Firm: a sign-up checkout is always a new firm, which the server always
  // gives the trial (plan_pricing.trial_eligible(None)), so firm sign-up
  // keeps the trial wording; a firm's own trial_eligible is on the Team API.
  const trialEligible = signupTrialEligible({ me: meForTrial, verify: verifyForTrial, plan: selectedPlan, promo: promoValidation })
  // Per plan: a firm checkout never carries on an individual trial.
  const tcFor = (plan: string) => trialCopy(trialEligible, `$${calculatePrice()}/${billingCycle === 'monthly' ? 'mo' : 'yr'}`, undefined,
    plan === 'firm' ? null : trialResume)
  const tc = tcFor(selectedPlan)

  const getStepLabel = (stepNum: number) => {
    if (selectedPlan === 'firm') {
      switch (stepNum) {
        case 1: return 'Account'
        case 2: return 'Plan'
        case 3: return 'Company'
        case 4: return 'Team'
        case 5: return 'Payment'
      }
    }
    switch (stepNum) {
      case 1: return 'Account'
      case 2: return 'Plan'
      case 3: return skipConfirmLook ? 'Payment' : nationwide ? 'Home state' : 'States'
      case 4: return 'Payment'
    }
    return ''
  }

  const sendVerificationCode = async () => {
    let over = false
    setLoading(true)
    setError('')

    try {
      const trimmedEmail = formData.email.trim().toLowerCase()

      // Sent again by itself (and by the second route) when no answer comes
      // back; a repeat gets the same code (lib/apiReach, 12/23).
      const response = await send('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmedEmail,
          first_name: formData.firstName,
          last_name: formData.lastName,
          phone: formData.phone.trim(),
          password: formData.password,
          referral_code: referralCode,
          // 12/21: the rest of the form is saved with the pending sign-up
          // (never shown back), so a reloaded page can come back to the
          // code box and the email's link can make the account.
          home_state: getStateAbbreviation(formData.homeState),
          home_county: formData.homeCounty,
          terms_accepted: agreedToTerms,
          privacy_accepted: agreedToPrivacy,
          timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } })(),
          client: 'web',
          plan: selectedPlan,
          ...adClickForSignup(),
          ...firstTouchForSignup(),
        }),
      }, { action: 'send_code', email: trimmedEmail })

      if (response.ok) {
        setError('')
        const data = await response.json().catch(() => ({}))
        const rt = typeof data.resume_token === 'string' ? data.resume_token : null
        setResumeToken(rt)
        const sent = sentAtFrom(data.resend_in)
        if (rt) saveResume({ email: trimmedEmail, resumeToken: rt, firstName: formData.firstName, plan: selectedPlan, cycle: billingCycle, sentAt: sent })
        setCodeResumed(false)
        setCodeSent(true)
        startWait(sent)
        setVerificationCode('')
      } else {
        const data = await response.json().catch(() => ({}))
        throw new Error(parseApiError(data, response.status === 429 ? TOO_MANY_TRIES : 'The code was not sent.'))
      }
    } catch (err: any) {
      if (isStopped(err)) { over = true; return } // changed or left while waiting
      setError(err.message || 'The code was not sent.')
    } finally {
      if (!over) setLoading(false)
    }
  }

  // Resend: without the password when this page holds a resume token (a
  // reloaded page no longer has the form); the old way otherwise.
  const resendCode = async () => {
    funnelEvent(API_URL, 'code_resend_tapped', codeFunnelOpts())
    if (!resumeToken || formData.password) return sendVerificationCode()
    await emailFreshCode()
  }

  const emailFreshCode = async () => {
    let over = false
    setLoading(true)
    setError('')
    try {
      const response = await send('/api/auth/resend-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email.trim().toLowerCase(), resume_token: resumeToken }),
      }, { action: 'resend_code', email: formData.email })
      const data = await response.json().catch(() => ({}))
      if (data?.code === 'signup_ended') { freshSignup(); return }
      if (!response.ok) throw new Error(parseApiError(data, response.status === 429 ? TOO_MANY_TRIES : 'The code was not sent.'))
      setError('')
      const sent = sentAtFrom(data.resend_in)
      startWait(sent)
      saveResume({ email: formData.email, resumeToken: resumeToken || '', firstName: formData.firstName, plan: selectedPlan, cycle: billingCycle, sentAt: sent })
      setVerificationCode('')
    } catch (err: any) {
      if (isStopped(err)) { over = true; return } // changed or left while waiting
      setError(err.message || 'The code was not sent.')
    } finally {
      if (!over) setLoading(false)
    }
  }

  // A mistyped address, corrected without filling the form in again: the
  // server moves this sign-up to the new address and emails it a code.
  const changeEmail = async (to: string) => {
    const next = to.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) { setError('That email address is not complete.'); return }
    if (next === formData.email.trim().toLowerCase()) { setNewEmail(null); await resendCode(); return }
    let over = false
    setLoading(true)
    setError('')
    changingEmail.current = true // the old address no longer holds the sign-up
    try {
      const response = await send('/api/auth/resend-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email.trim().toLowerCase(), resume_token: resumeToken, new_email: next }),
      }, { action: 'resend_code', email: next })
      const data = await response.json().catch(() => ({}))
      if (data?.code === 'signup_ended') { freshSignup(); return }
      if (!response.ok) throw new Error(parseApiError(data, response.status === 429 ? TOO_MANY_TRIES : 'The address was not changed.'))
      if (data.email !== next) throw new Error('The address was not changed.')
      setFormData(prev => ({ ...prev, email: next }))
      const sent = sentAtFrom(data.resend_in)
      saveResume({ email: next, resumeToken: resumeToken || '', firstName: formData.firstName, plan: selectedPlan, cycle: billingCycle, sentAt: sent })
      setNewEmail(null)
      setUndeliverable(false)
      startWait(sent)
      setVerificationCode('')
    } catch (err: any) {
      if (isStopped(err)) { over = true; return } // changed or left while waiting
      setError(err.message || 'The address was not changed.')
    } finally {
      changingEmail.current = false
      if (!over) setLoading(false)
    }
  }

  // Back from a reload, and the server no longer holds the verification:
  // the code box again, email filled in, with a fresh code on its way.
  const backToCodeStep = async () => {
    saveResume({ email: formData.email, resumeToken: resumeToken || '', firstName: formData.firstName, plan: selectedPlan, cycle: billingCycle })
    setVerificationToken(null)
    setCodeResumed(true)
    setCodeSent(true)
    setStep(1)
    await emailFreshCode()
  }

  // The code screen's funnel rows: filed under the email with this
  // browser's resume token; the detail says phone / computer and which
  // app's built-in browser, if any (a label, never the User-Agent).
  const codeFunnelOpts = (extra?: string) => ({
    token: null,
    email: formData.email.trim() || null,
    resumeToken,
    detail: codeScreenDetail(typeof navigator !== 'undefined' ? navigator.userAgent : '', extra),
  })

  const verifyCode = async (typed?: string) => {
    const code = cleanCode(typed ?? verificationCode)
    if (code.length !== 6) {
      setError('Please enter the complete 6-digit code')
      return
    }

    let over = false
    setLoading(true)
    setError('')

    try {
      const response = await send('/api/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email.trim().toLowerCase(),
          code: code,
        }),
      }, { action: 'verify_code', email: formData.email })

      if (response.ok) {
        setError('')
        const data = await response.json()
        setVerificationToken(data.verification_token)
        setVerifyForTrial(data)
        // A page that came back after a reload has only the email: the rest
        // comes from the sign-up (the password stays on the server).
        if (!formData.password) {
          if (data.home_county && !formData.homeState) pendingHomeCounty.current = data.home_county
          setFormData(prev => ({
            ...prev,
            firstName: prev.firstName || data.first_name || '',
            lastName: prev.lastName || data.last_name || '',
            phone: prev.phone || data.phone || '',
            homeState: prev.homeState || (data.home_state ? getStateFullName(data.home_state) : ''),
          }))
        }
        
        // Check if Ground Goat employee - register immediately and skip subscription
        if (formData.email.toLowerCase().endsWith('@groundgoat.com')) {
          // Register the user directly
          const registerResponse = await fetch(`${API_URL}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              first_name: formData.firstName,
              last_name: formData.lastName,
              phone: formData.phone.trim(),
              email: formData.email.trim().toLowerCase(),
              password: formData.password || undefined,
              home_state: getStateAbbreviation(formData.homeState),
              home_county: formData.homeCounty,
              referral_code: referralCode,  // Pass referral code
              verification_token: data.verification_token,  // Pass verification token
              terms_accepted: agreedToTerms,
              privacy_accepted: agreedToPrivacy,
              ...firstTouchForSignup(),
            }),
          })

          if (!registerResponse.ok) {
            const regData = await registerResponse.json().catch(() => ({}))
            throw new Error(regData.detail || 'Your account was not created.')
          }

          const authData = await registerResponse.json()
          clearResume()
          forgetReferral()
          safeStorage.set('auth_token', authData.access_token)
          if (authData.refresh_token) {
            safeStorage.set('refresh_token', authData.refresh_token)
          }

          // Get user data
          const userResponse = await fetch(`${API_URL}/api/auth/me`, {
            headers: { 'Authorization': `Bearer ${authData.access_token}` }
          })
          if (userResponse.ok) {
            const userData = await userResponse.json()
            safeStorage.set('user', JSON.stringify(userData))
          }

          router.push('/account?welcome=true')
          return
        }
        
        setStep(2)
      } else {
        const data = await response.json().catch(() => ({}))
        if (response.status === 400) funnelEvent(API_URL, 'code_entered_wrong', codeFunnelOpts())
        throw new Error(parseApiError(data, response.status === 429 ? TOO_MANY_TRIES : 'Invalid verification code'))
      }
    } catch (err: any) {
      if (isStopped(err)) { over = true; return } // changed or left while waiting
      setError(err.message || 'Your code was not checked.')
    } finally {
      if (!over) setLoading(false)
    }
  }

  // The account is made and the server has its referrer: the next person on
  // this browser must not be credited to it, nor by a reload of this address.
  const forgetReferral = () => {
    safeStorage.remove(REFERRAL_KEY)
    setReferralCode(null)
    dropRefFromAddress()
  }

  // The email's link was tapped (here or in any other browser) and made the
  // account: carry on signed in, at the plan step, as a person sent here
  // from Sign In is (the form is emptied so checkout uses the session).
  const continueSignedIn = async (accessToken: string, refreshToken?: string | null) => {
    const email = formData.email.trim().toLowerCase()
    safeStorage.set('auth_token', accessToken)
    if (refreshToken) safeStorage.set('refresh_token', refreshToken)
    clearResume()
    try {
      const r = await fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } })
      if (r.ok) safeStorage.set('user', JSON.stringify(await r.json()))
    } catch { /* the plan step reads it again */ }
    if (email.endsWith('@groundgoat.com')) { router.push('/account?welcome=true'); return }
    setFormData({ firstName: '', lastName: '', phone: '', email: '', password: '', confirmPassword: '', homeState: '', homeCounty: '' })
    setVerificationToken(null)
    setResumeToken(null)
    setCodeSent(false)
    setError('')
    setStep(2)
  }

  // Back at the sign-up page after a reload, a discarded tab, or later on
  // this device: straight to the code box for the email it was sent to, or
  // to the plan step once that code was verified (12/28).
  useEffect(() => {
    if (initialStep !== 1) return
    // Back from the payment page: a signed-in person goes on with the session
    // (above); a firm has no account until it pays, so it comes back here.
    if (cancelled && safeStorage.get('auth_token')) return
    const r = loadResume()
    if (!r) return
    setFormData(prev => ({ ...prev, email: r.email, firstName: prev.firstName || r.firstName }))
    // A plan or cycle in the address (just clicked) wins over the saved one.
    if (!urlPlan && r.plan && r.plan in PLANS) setSelectedPlan(r.plan as keyof typeof PLANS)
    if (!urlCycle(searchParams.get('cycle')) && r.cycle) setBillingCycle(r.cycle)
    setResumeToken(r.resumeToken)
    const v = r.verified
    if (v) {
      pendingHomeCounty.current = v.homeCounty
      setFormData(prev => ({ ...prev, lastName: v.lastName, phone: v.phone, homeState: v.homeState, homeCounty: v.homeCounty }))
      setVerifyForTrial({ trial_eligible: v.trialEligible })
      setVerificationToken(v.token)
      setStep(2)
      return
    }
    startWait(r.sentAt ?? null)
    setCodeResumed(true)
    setCodeSent(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // At the plan step with a verified code: keep what a reload needs to come
  // back here (phones reload the tab after the mail app, 12/28).
  useEffect(() => {
    if (step !== 2 || !verificationToken || !resumeToken) return
    saveResume({
      email: formData.email, resumeToken, firstName: formData.firstName, plan: selectedPlan, cycle: billingCycle,
      verified: {
        token: verificationToken, lastName: formData.lastName, phone: formData.phone,
        homeState: formData.homeState, homeCounty: formData.homeCounty,
        trialEligible: readTrialEligible(verifyForTrial),
      },
    })
    const href = followChoice(window.location.href, selectedPlan, billingCycle)
    if (href) setAddress(href)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, verificationToken, selectedPlan, billingCycle, formData.homeCounty])

  // Browser Back from the payment page can show this page exactly as it was
  // left, on "Setting Up Your Account": back to the plan step instead.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setStep((n) => (n === (selectedPlan === 'firm' ? 5 : 4) ? 2 : n))
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [selectedPlan])

  const onCodeScreen = step === 1 && codeSent

  // The long form turns into the short code card. Without this the phone is
  // left where the Send button was, which is now the footer, and the code
  // box is off screen above (seen 12/21 on the live site). Same after a
  // reload, where the browser puts back the old scroll position.
  useEffect(() => {
    if (!onCodeScreen) return
    const toTop = () => window.scrollTo({ top: 0, behavior: 'auto' })
    toTop()
    const t = window.setTimeout(toTop, 150)
    return () => window.clearTimeout(t)
  }, [onCodeScreen])

  const codeScreenLogged = useRef('')
  useEffect(() => {
    if (!onCodeScreen) return
    const key = `${formData.email}|${resumeToken}|${codeResumed}`
    if (codeScreenLogged.current === key) return
    codeScreenLogged.current = key
    funnelEvent(API_URL, codeResumed ? 'code_screen_resumed' : 'code_screen_shown', codeFunnelOpts())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onCodeScreen, resumeToken, codeResumed])

  // Best effort: the page was hidden or closed with the code box open
  // (gone to the mail app). At most 3 a page load.
  const leftLogged = useRef(0)
  useEffect(() => {
    if (!onCodeScreen) return
    let hidden = false
    const left = () => {
      if (hidden || leftLogged.current >= 3) return
      hidden = true
      leftLogged.current += 1
      funnelEvent(API_URL, 'code_screen_left', codeFunnelOpts())
    }
    const onVis = () => { if (document.visibilityState === 'hidden') left(); else hidden = false }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', left)
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', left) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onCodeScreen, resumeToken])

  // Was the email's link tapped? Ask every few seconds while the page is in
  // front, and at once when it comes back (from the mail app, the back /
  // forward cache, or another tab of this browser signing in).
  const checkingStatus = useRef(false)
  useEffect(() => {
    if (!onCodeScreen || !resumeToken) return
    let live = true
    const check = async () => {
      if (!live || checkingStatus.current || changingEmail.current || document.visibilityState === 'hidden') return
      checkingStatus.current = true
      try {
        const r = await fetch(`${API_URL}/api/auth/signup-status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: formData.email.trim().toLowerCase(), resume_token: resumeToken }),
        })
        if (!r.ok || !live) return
        const d = await r.json()
        if (!live || changingEmail.current) return
        if (d.status === 'waiting') setUndeliverable(!!d.undeliverable)
        if (d.status === 'verified' && d.access_token) {
          forgetReferral()
          await continueSignedIn(d.access_token, d.refresh_token)
        } else if (d.status === 'ended') {
          // An older session: no sign-up was made here, so the referral stays.
          const tok = safeStorage.get('auth_token')
          if (tok) { await continueSignedIn(tok, safeStorage.get('refresh_token')); return }
          freshSignup() // by itself, everything typed still there (12/30)
        }
      } catch {
        // offline for a moment: the next check tries again
      } finally {
        checkingStatus.current = false
      }
    }
    const t = window.setInterval(check, STATUS_POLL_MS)
    const onBack = () => { if (document.visibilityState !== 'hidden') check() }
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    window.addEventListener('pageshow', onBack)
    check()
    return () => {
      live = false
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
      window.removeEventListener('pageshow', onBack)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onCodeScreen, resumeToken, formData.email])

  // The code box scrolls to the top of what is visible when focused, so on
  // a small phone with the keyboard open "Verify" and "Resend code" stay in
  // view below it.
  const scrollCodeIntoView = () => {
    const el = codeInputRef.current
    if (!el) return
    window.setTimeout(() => {
      const top = el.getBoundingClientRect().top + window.scrollY - 96
      window.scrollTo({ top: Math.max(0, top), behavior: 'auto' })
    }, 350)
  }

  // "Use a different email": forget this sign-up and edit the form.
  const useDifferentEmail = () => {
    clearResume()
    setResumeToken(null)
    setCodeResumed(false)
    setCodeSent(false)
    setVerificationCode('')
    setNewEmail(null)
    setUndeliverable(false)
    setError('')
    stopWaiting()
  }

  // The pending sign-up is gone from the server and this page (back from a
  // reload) no longer has the password: the form again, everything typed
  // still in it (12/30). With the password, resendCode starts one by itself.
  const freshSignup = () => {
    useDifferentEmail()
    setVerificationToken(null)
    setStep(1)
    setError(SIGNUP_ENDED_FRESH)
  }

  // The same on the plan step (12/28, a shared computer): nothing of the
  // person stays, on the page or in the browser.
  const startOver = () => {
    useDifferentEmail()
    // The account was already made here and its checkout did not open: that
    // session goes too, never one signed in from another tab.
    if (madeSession.current && safeStorage.get('auth_token') === madeSession.current) {
      for (const k of ['auth_token', 'refresh_token', 'user']) safeStorage.remove(k)
    }
    setMeForTrial(null)
    setMeChecked(false)
    setProfileHomeState(null)
    setPickedHomeState('')
    setSelectedPlan(initialPlan)
    setBillingCycle(searchParams.get('cycle') === 'annual' ? 'annual' : 'monthly')
    setSelectedAreas([])
    upsellShown.current = false
    setFirmData(NO_FIRM)
    setFirmFieldErrors({ firmWebsite: '', firmPhone: '' })
    setFirmLogoError('')
    setTeamMembers([])
    setNewMember(NO_MEMBER)
    setShowAddMember(false)
    setAdditionalSeats(0)
    setPromoCode('')
    setPromoValidation(null)
    // Kept while no sign-up has used it (a mistyped email, same person).
    setReferralCode(new URLSearchParams(window.location.search).get('ref') || safeStorage.get(REFERRAL_KEY))
    setVerificationToken(null)
    setVerifyForTrial(null)
    pendingHomeCounty.current = null
    setFormData({ firstName: '', lastName: '', phone: '', email: '', password: '', confirmPassword: '', homeState: '', homeCounty: '' })
    setAgreedToTerms(false)
    setAgreedToPrivacy(false)
    setStep(1)
  }

  // Funnel log (12/20): where a sign-up stopped, without ever asking them.
  // A new sign-up has no account yet at the plan step: the verified email +
  // its verification token let the server file the row under them.
  // Someone typing a new account in never borrows a session left in this
  // browser by another account (token null = the not-signed-in endpoint).
  const funnelOpts = (detail?: string) => ({
    detail,
    token: formData.email.trim() ? null : undefined,
    email: formData.email.trim() || null,
    verificationToken,
  })
  const planStepLogged = useRef(false)
  const plansFailLogged = useRef(false)
  useEffect(() => {
    if (step === 2 && gate === 'ok' && !planStepLogged.current) {
      planStepLogged.current = true
      funnelEvent(API_URL, 'plan_screen_viewed', funnelOpts('signup plan step'))
    }
    if ((step === 2 || step === 3) && gate === 'waiting' && !plansFailLogged.current) {
      plansFailLogged.current = true
      funnelEvent(API_URL, 'plans_load_failed', funnelOpts())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, gate])

  const handleContinue = async () => {
    // Plan, summary and checkout wait until the server's switch is read, so
    // what is shown is what the server bills (same rule as /upgrade).
    if (step >= 2 && gate !== 'ok') return
    if (step === 2) funnelEvent(API_URL, 'subscribe_tapped', funnelOpts(`${selectedPlan} ${billingCycle}`))
    if (step === 1) {
      if (!codeSent) {
        const validationError = validateStep1()
        if (validationError) {
          setError(validationError)
          return
        }
        if (!agreedToTerms || !agreedToPrivacy) {
          setError('You must agree to the Terms of Service and Privacy Policy to create an account.')
          return
        }
        await sendVerificationCode()
      } else {
        await verifyCode()
      }
    } else if (step === 2) {
      if (skipConfirm) {
        const validationError = validateStep3()
        if (validationError) {
          setError(validationError)
          return
        }
        setStep(4)
        await handleRegistration()
      } else {
        setStep(3)
      }
    } else if (step === 3) {
      if (selectedPlan === 'firm') {
        const validationError = validateFirmProfile()
        if (validationError) {
          setError(validationError)
          return
        }
        setStep(4)
      } else {
        const validationError = validateStep3()
        if (validationError) {
          setError(validationError)
          return
        }
        if (nationwide && !homeStateKnown && !(await saveHomeToProfile())) return
        setStep(4)
        await handleRegistration()
      }
    } else if (step === 4) {
      if (selectedPlan === 'firm') {
        setStep(5)
        await handleFirmRegistration()
      }
    }
  }

  const validatePromoCode = async () => {
    if (!promoCode.trim()) return
    setValidatingPromo(true)
    setPromoValidation(null)
    try {
      // Only looks the code up, so asking again is harmless.
      const res = await keepTrying(async () => askAgainIfBusy(await fetch(`${API_URL}/api/promo-codes/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The plan actually being bought — not always 'firm' (audit 11/12: a
        // firm-only code was shown as valid on a Basic sign-up).
        body: JSON.stringify({ code: promoCode.trim(), subscription_type: selectedPlan }),
      })), { alive: () => onPage.current })
      const data = await res.json()
      setPromoValidation(data)
    } catch (err) {
      if (isStopped(err)) return
      setPromoValidation({ valid: false, error: 'This code was not checked, so it is not applied.' })
    } finally {
      setValidatingPromo(false)
    }
  }

  // One promo-code box, shown on the plan step (or the home-state step).
  const promoBox = (
              <div className="card">
                <h3 className="text-lg font-semibold text-white mb-4">Promo Code</h3>
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromoValidation(null) }}
                    className="flex-1 min-w-0 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none uppercase"
                    placeholder="Enter promo code (optional)"
                  />
                  <button
                    onClick={validatePromoCode}
                    disabled={validatingPromo || !promoCode.trim()}
                    className="btn-secondary px-6 max-sm:px-4 shrink-0 disabled:opacity-50"
                  >
                    {validatingPromo ? 'Checking...' : 'Apply'}
                  </button>
                </div>
                {promoValidation?.valid && (
                  <div className="mt-3 flex items-center gap-2 text-green-400 text-sm">
                    <span>✓</span>
                    <span>
                      {promoValidation.description || (
                        promoValidation.discount_type === 'percent_off'
                          ? `${promoValidation.discount_value}% off applied!`
                          : `$${promoValidation.discount_value} off applied!`
                      )}
                    </span>
                  </div>
                )}
                {promoValidation && !promoValidation.valid && (
                  <p className="mt-3 text-red-400 text-sm">{promoValidation.error || 'Invalid promo code'}</p>
                )}
              </div>
  )


  const handleFirmRegistration = async () => {
    setLoading(true)
    setError('')
    
    try {
      // Sent again by itself with one key per press: one checkout (keepTrying).
      const response = await sendCheckout((once) => fetch(`${API_URL}/api/auth/firm-checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...once },
        signal: AbortSignal.timeout?.(60000),
        body: JSON.stringify({
          admin_email: formData.email,
          // A page back from a reload has no password: the verified
          // sign-up's saved one is used (12/21).
          admin_password: formData.password || undefined,
          verification_token: verificationToken || undefined,
          admin_first_name: formData.firstName,
          admin_last_name: formData.lastName,
          firm_name: firmData.firmName,
          firm_website: firmData.firmWebsite.trim(),
          firm_phone: firmData.firmPhone.trim(),
          firm_address: firmData.firmAddress.trim(),
          firm_city: firmData.firmCity.trim(),
          firm_state: firmData.firmState,
          firm_zip: firmData.firmZip.trim(),
          admin_phone: formData.phone.trim(),
          team_members: teamMembers.map(m => ({
            email: m.email,
            first_name: m.firstName,
            last_name: m.lastName,
            phone: m.phone.trim(),
          })),
          home_state: getStateAbbreviation(formData.homeState),
          home_county: formData.homeCounty,
          // Today's firm plan is annual only; per-user pricing is monthly or
          // annual, as chosen on the plan step (CONTRACT §7).
          billing_cycle: firmPerUser ? billingCycle : 'annual',
          additional_seats: firmPerUser ? 0 : additionalSeats,
          // Per-user pricing: the exact number of users to bill (the server
          // uses it when present, else reads additional_seats the old way).
          ...(firmPerUser ? { paid_users: firmUsers } : {}),
          promo_code: promoValidation?.valid ? promoCode.trim().toUpperCase() : null,
          referral_code: referralCode,
          logo_base64: firmData.firmLogo || null,
          ...firstTouchForSignup(),
        }),
      }), heldUntilOnline)
      setError('')

      if (response.ok) {
        const data = await response.json()
        if (data.checkout_url) {
          funnelEvent(API_URL, 'stripe_redirect_started', funnelOpts('firm'))
          // The stored code stays until the firm has paid (a cancelled payment
          // sends it again); the address must not bring it back after that.
          // Storage blocked: the address is the only copy, so it stays.
          if (safeStorage.get(REFERRAL_KEY) === referralCode) dropRefFromAddress()
          window.location.href = data.checkout_url
          return
        }
      } else {
        const errorData = await response.json().catch(() => ({}))
        if (resumeToken && verificationLapsed(response.status, errorData, !!formData.password)) { await backToCodeStep(); return }
        // A 4xx detail is written for the customer; a 5xx means we broke.
        if (response.status < 500) throw new CustomerMessage(parseApiError(errorData, ''))
        throw new Error(`firm checkout HTTP ${response.status}`)
      }
    } catch (err: any) {
      if (isStopped(err)) return
      console.error('Firm registration error:', err)
      setError(paymentErrorText(err))
      setStep(4)
    } finally {
      setLoading(false)
    }
  }

  const handleRegistration = async () => {
    setLoading(true)
    setError('')
    
    try {
      const trimmedEmail = formData.email.trim().toLowerCase()

      let accessToken: string

      if (!trimmedEmail) {
        // No account details on the form — the user arrived directly at plan
        // selection (redirected from /signin or the "Choose a Plan" banner)
        // and is already signed in. Use the existing session for checkout.
        const existingToken = safeStorage.get('auth_token')
        if (!existingToken) {
          router.push('/signin')
          return
        }
        const meResponse = await fetch(`${API_URL}/api/auth/me`, {
          headers: { 'Authorization': `Bearer ${existingToken}` }
        })
        if (!meResponse.ok) {
          // Stale session — have them sign in again
          safeStorage.remove('auth_token')
          router.push('/signin')
          return
        }
        accessToken = existingToken
        const userData = await meResponse.json()
        safeStorage.set('user', JSON.stringify(userData))

        // Skip subscription for Ground Goat employees
        if (userData.account_type === 'groundgoat_sales' || userData.account_type === 'groundgoat_admin') {
          router.push('/account?welcome=true')
          return
        }
      } else {
        // Attempt registration; if the account already exists, fall back to login
        let authData
        // One account per email on the server: if a lost answer was really a
        // yes, the repeat says "already registered" and the log-in below goes
        // on. Without the password here it cannot, so then it is sent once.
        const registerResponse = await keepTrying(() => sendOnce(async () => {
          const r = await fetch(`${API_URL}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            first_name: formData.firstName,
            last_name: formData.lastName,
              phone: formData.phone.trim(),
            email: trimmedEmail,
            // Left out by a page back from a reload: the server uses the
            // verified sign-up's saved password (12/21).
            password: formData.password || undefined,
            home_state: getStateAbbreviation(formData.homeState),
            home_county: formData.homeCounty,
            referral_code: referralCode,
            verification_token: verificationToken,
            terms_accepted: agreedToTerms,
            privacy_accepted: agreedToPrivacy,
            // Google Ads click id from the landing page, for server-side
            // conversion matching (backend ad_conversions.py).
            ...adClickForSignup(),
            ...firstTouchForSignup(),
          }),
          })
          return formData.password ? askAgainIfGateway(r) : r
        }, heldUntilOnline), { ...heldUntilOnline, maxTries: formData.password ? 4 : 1, onWaiting: () => setError(STILL_CONNECTING) })
        setError('')

        if (!registerResponse.ok) {
          const data = await registerResponse.json().catch(() => ({}))
          if (resumeToken && verificationLapsed(registerResponse.status, data, !!formData.password)) { await backToCodeStep(); return }
          if (data.detail?.includes('already') || data.detail?.includes('exists')) {
            // Back from a reload there is no password to log in with.
            // Nothing to come back to: no resume token, nothing is saved again.
            if (!formData.password) { clearResume(); setResumeToken(null); throw new CustomerMessage(EMAIL_HAS_ACCOUNT) }
            // Account already exists — log in and continue to checkout
            const loginResponse = await keepTrying(async () => askAgainIfGateway(await fetch(`${API_URL}/api/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                email: trimmedEmail,
                password: formData.password,
              }),
            })), { alive: () => onPage.current, maxTries: 4 })
            if (!loginResponse.ok) {
              // Say the true thing for each answer (12/28): a wrong password,
              // too many tries, or our own fault (the payment-error line).
              if (loginResponse.status === 401) throw new CustomerMessage('This email already has an account, and that password does not match it.')
              if (loginResponse.status === 429) throw new CustomerMessage(signinErrorText(429))
              if (loginResponse.status === 403) throw new CustomerMessage(signinErrorText(403))
              throw new Error(`login HTTP ${loginResponse.status}`)
            }
            authData = await loginResponse.json()
          } else {
            if (registerResponse.status < 500) throw new CustomerMessage(parseApiError(data, ''))
            throw new Error(`register HTTP ${registerResponse.status}`)
          }
        } else {
          authData = await registerResponse.json()
          // Meta conversion: the account was just created. Not on the
          // "already registered → log in" fallback above.
          trackCompleteRegistration()
          // Google (GTM dataLayer `sign_up`): same moment, same rule.
          trackGoogleSignUp()
        }

        accessToken = authData.access_token
        // The account exists: nothing to come back to. Without a password
        // here, pressing the button again goes on with the session.
        clearResume()
        setVerificationToken(null)
        if (!formData.password) setFormData(prev => ({ ...prev, email: '' }))
        safeStorage.set('auth_token', authData.access_token)
        madeSession.current = authData.access_token
        if (authData.refresh_token) {
          safeStorage.set('refresh_token', authData.refresh_token)
        }
        // Clear referral code after successful registration
        forgetReferral()

        const userResponse = await fetch(`${API_URL}/api/auth/me`, {
          headers: { 'Authorization': `Bearer ${accessToken}` }
        })

        if (userResponse.ok) {
          const userData = await userResponse.json()
          safeStorage.set('user', JSON.stringify(userData))

          // Skip subscription for Ground Goat employees
          if (userData.account_type === 'groundgoat_sales' || userData.account_type === 'groundgoat_admin') {
            router.push('/account?welcome=true')
            return
          }
        }
      }

      // Nationwide (CONTRACT §2.5): one plan for every state, sent with the
      // home state and no additional areas.
      const checkoutStates = nationwide
        ? (homeStateAbbr ? [homeStateAbbr] : [])
        : selectedAreas.map(area => getStateAbbreviation(area.state))
      if (checkoutStates.length > 0) {
        // Sent again by itself with one key per press: one checkout (keepTrying).
        const checkoutResponse = await sendCheckout((once) => fetch(`${API_URL}/api/subscriptions/checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
            ...once,
          },
          signal: AbortSignal.timeout?.(60000),
          body: JSON.stringify({
            subscription_type: selectedPlan,
            state: checkoutStates[0],
            county: null,
            billing_cycle: billingCycle, // what the person chose on the plan step
            additional_areas: checkoutStates.slice(1).map(state => ({
              state,
              county: null,
            })),
            promo_code: promoValidation?.valid ? promoCode.trim().toUpperCase() : null,
            // A tab the app opened (12/20): Stripe returns to "You're all set"
            // with a button back to the app.
            app_origin: appOrigin(),
          }),
        }), heldUntilOnline)
        setError('')

        if (checkoutResponse.ok) {
          const checkoutData = await checkoutResponse.json()
          if (checkoutData.checkout_url) {
            if (promiseBroken(trialResume, checkoutData)) {
              setTrialResume(null)
              setError(PROMISE_BROKEN_TEXT)
              setStep(skipConfirm ? 2 : 3)
              return
            }
            funnelEvent(API_URL, 'stripe_redirect_started', { token: accessToken, detail: `${selectedPlan} ${billingCycle}` })
            window.location.href = checkoutData.checkout_url
            return
          } else {
            throw new Error('checkout returned no payment page')
          }
        } else {
          const errorData = await checkoutResponse.json().catch(() => ({}))
          if (checkoutResponse.status < 500) throw new CustomerMessage(parseApiError(errorData, ''))
          throw new Error(`checkout HTTP ${checkoutResponse.status}`)
        }
      }

      router.push('/account?welcome=true')
      
    } catch (err: any) {
      if (isStopped(err)) return
      console.error('Registration error:', err)
      reportPaymentError(API_URL, typeof window !== 'undefined' ? safeStorage.get('auth_token') : null, err)
      setError(paymentErrorText(err))
      setStep(skipConfirm ? 2 : 3)
    } finally {
      setLoading(false)
    }
  }

  const signInLink = error === EMAIL_HAS_ACCOUNT && (
    <> <Link href="/signin" className="text-gg-pink hover:underline">Sign In</Link></>
  )

  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-4xl mx-auto px-6">
        {/* Referral Banner */}
        {referrerInfo && (
          <div className="bg-gg-pink/10 border border-gg-pink/30 rounded-xl p-4 mb-8 text-center">
            <p className="text-gg-pink">
              🎉 You were referred by <span className="font-semibold">{referrerInfo.first_name}</span>!
            </p>
          </div>
        )}

        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="font-display text-4xl font-bold text-white mb-4">
            Create Your Account
          </h1>
          <p className="text-gg-gray-400">
            {step === 1 && !codeSent && 'Enter your information to get started'}
            {step === 1 && codeSent && 'Enter the code we emailed you'}
            {step === 2 && 'Choose your subscription plan'}
            {step === 3 && selectedPlan === 'firm' && 'Tell us about your company'}
            {step === 3 && selectedPlan !== 'firm' && gate === 'ok' && (nationwide ? 'Choose your home state' : 'Select your states')}
            {step === 4 && selectedPlan === 'firm' && 'Add your team members'}
            {step === 4 && selectedPlan !== 'firm' && 'Setting up your account...'}
            {step === 5 && 'Setting up your account...'}
          </p>
          {/* Owner 9/29: one button that opens the home-page promo video in a
              pop-up, on the first step only so the plan/state steps keep
              their room. */}
          {step === 1 && !codeSent && (
            <div className="mt-5">
              <WhatIsGroundGoatButton />
            </div>
          )}
        </div>

        {/* Progress Steps */}
        <div className="flex items-center justify-center gap-2 sm:gap-4 mb-12">
          {Array.from({ length: getTotalSteps() }, (_, i) => i + 1).map((stepNum) => (
            <div key={stepNum} className="flex items-center">
              <div className={`flex items-center gap-2 ${step >= stepNum ? 'text-gg-pink' : 'text-gg-gray-500'}`}>
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold ${step >= stepNum ? 'bg-gg-pink text-black' : 'bg-gg-gray-700'}`}>
                  {stepNum}
                </div>
                <span className="hidden sm:inline">{getStepLabel(stepNum)}</span>
              </div>
              {stepNum < getTotalSteps() && <div className="w-6 sm:w-12 h-px bg-gg-gray-700 mx-1 sm:mx-2" />}
            </div>
          ))}
        </div>

        {/* Step Content */}
        <div className="max-w-xl mx-auto">
          {/* Step 1: Account Info */}
          {step === 1 && !codeSent && (
            <div className="card">
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="signup-first-name" className="block text-sm font-medium text-gg-gray-300 mb-2">First Name</label>
                    <input
                      id="signup-first-name"
                      type="text"
                      name="firstName"
                      value={formData.firstName}
                      onChange={handleInputChange}
                      className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="John"
                    />
                  </div>
                  <div>
                    <label htmlFor="signup-last-name" className="block text-sm font-medium text-gg-gray-300 mb-2">Last Name</label>
                    <input
                      id="signup-last-name"
                      type="text"
                      name="lastName"
                      value={formData.lastName}
                      onChange={handleInputChange}
                      className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="Doe"
                    />
                  </div>
                </div>

                {/* Required for every subscriber (owner 2026-10-07). */}
                <div>
                  <label htmlFor="signup-phone" className="block text-sm font-medium text-gg-gray-300 mb-2">Phone Number</label>
                  <input
                    id="signup-phone"
                    type="tel"
                    name="phone"
                    autoComplete="tel"
                    value={formData.phone}
                    onChange={handleInputChange}
                    className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                    placeholder="(555) 123-4567"
                  />
                </div>

                <div>
                  <label htmlFor="signup-email" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                  <input
                    id="signup-email"
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                    placeholder="john@example.com"
                  />
                  {emailSuggestion(formData.email) && (
                    <button type="button" onClick={() => { setFormData(prev => ({ ...prev, email: emailSuggestion(prev.email) || prev.email })); stopWaiting() }}
                      className="text-gg-pink hover:underline text-sm mt-2 break-all" data-testid="email-suggestion">
                      Did you mean {emailSuggestion(formData.email)}?
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="signup-password" className="block text-sm font-medium text-gg-gray-300 mb-2">Password</label>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={formData.password}
                      onChange={handleInputChange}
                      className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 pr-12 focus:border-gg-pink focus:outline-none"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-gg-gray-500 hover:text-gg-gray-300"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-confirm-password" className="block text-sm font-medium text-gg-gray-300 mb-2">Confirm Password</label>
                  <input
                    id="signup-confirm-password"
                    type="password"
                    name="confirmPassword"
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                    placeholder="••••••••"
                  />
                </div>

              {/* Terms + Privacy sit directly under Confirm Password (owner,
                          2026-07-31). They used to live outside the step container,
                          which rendered them at the very bottom of EVERY step. */}
                      <div className="space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreedToTerms}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-gg-gray-600 bg-gg-gray-900 text-gg-pink accent-gg-pink cursor-pointer flex-shrink-0"
                  />
                  <span className="text-gg-gray-400 text-sm">
                    I have read and agree to the{' '}
                    <Link href="/terms" className="text-gg-pink hover:underline">Terms of Service</Link>
                  </span>
                </label>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreedToPrivacy}
                    onChange={(e) => setAgreedToPrivacy(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-gg-gray-600 bg-gg-gray-900 text-gg-pink accent-gg-pink cursor-pointer flex-shrink-0"
                  />
                  <span className="text-gg-gray-400 text-sm">
                    I have read and agree to the{' '}
                    <Link href="/privacy" className="text-gg-pink hover:underline">Privacy Policy</Link>
                  </span>
                </label>
                {error === 'You must agree to the Terms of Service and Privacy Policy to create an account.' && (
                  <p className="text-red-400 text-sm">{error}</p>
                )}
              </div>

                {/* Home Location */}
                <div className="pt-4 border-t border-gg-gray-700">
                  <p className="text-sm text-gg-gray-400 mb-4">
                    <MapPin size={14} className="inline mr-1" />
                    Your home location helps us send you relevant notifications
                  </p>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label id="signup-home-state-label" className="block text-sm font-medium text-gg-gray-300 mb-2">Home State</label>
                      <div className="relative">
                        <button
                          id="signup-home-state-button"
                          aria-labelledby="signup-home-state-label signup-home-state-button"
                          aria-expanded={showHomeStateDropdown}
                          type="button"
                          onClick={() => {
                            setShowHomeStateDropdown(!showHomeStateDropdown)
                            setShowHomeCountyDropdown(false)
                          }}
                          className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-left text-black flex items-center justify-between focus:border-gg-pink focus:outline-none"
                        >
                          <span className={formData.homeState ? 'text-black' : 'text-gray-500'}>
                            {formData.homeState || 'Select...'}
                          </span>
                          <ChevronDown size={16} className={`text-gray-500 transition-transform ${showHomeStateDropdown ? 'rotate-180' : ''}`} />
                        </button>

                        {showHomeStateDropdown && (
                          <div className="absolute z-20 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-xl max-h-48 overflow-y-auto">
                            {US_STATES.map(state => (
                              <button
                                key={state}
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({ ...prev, homeState: state, homeCounty: '' }))
                                  setShowHomeStateDropdown(false)
                                }}
                                className="w-full px-4 py-2 text-left text-sm text-black hover:bg-gray-100 transition-colors"
                              >
                                {state}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label id="signup-home-county-label" className="block text-sm font-medium text-gg-gray-300 mb-2">Home County</label>
                      <div className="relative">
                        <button
                          id="signup-home-county-button"
                          aria-labelledby="signup-home-county-label signup-home-county-button"
                          aria-expanded={showHomeCountyDropdown}
                          type="button"
                          onClick={() => {
                            if (formData.homeState) {
                              setShowHomeCountyDropdown(!showHomeCountyDropdown)
                              setShowHomeStateDropdown(false)
                            }
                          }}
                          disabled={!formData.homeState}
                          className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-left text-black flex items-center justify-between focus:border-gg-pink focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <span className={formData.homeCounty ? 'text-black' : 'text-gray-500'}>
                            {formData.homeCounty || (formData.homeState ? 'Select...' : 'Select state first')}
                          </span>
                          <ChevronDown size={16} className={`text-gray-500 transition-transform ${showHomeCountyDropdown ? 'rotate-180' : ''}`} />
                        </button>

                        {showHomeCountyDropdown && homeCounties.length > 0 && (
                          <div className="absolute z-20 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-xl max-h-48 overflow-y-auto">
                            {homeCounties.map(county => (
                              <button
                                key={county}
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({ ...prev, homeCounty: county }))
                                  setShowHomeCountyDropdown(false)
                                }}
                                className="w-full px-4 py-2 text-left text-sm text-black hover:bg-gray-100 transition-colors"
                              >
                                {county}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {error && (
                  <p className="text-red-400 text-sm">{error}</p>
                )}

                {sendNote && (
                  <p className="text-gg-gray-300 text-sm" role="status">{sendNote}</p>
                )}

                <button
                  onClick={handleContinue}
                  disabled={loading || !agreedToTerms || !agreedToPrivacy}
                  className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? <Loader2 size={20} className="animate-spin" /> : <>Send Verification Code <ArrowRight size={20} /></>}
                </button>

                <p className="text-center text-gg-gray-500 text-sm">
                  Already have an account?{' '}
                  <Link href="/signin" className="text-gg-pink hover:underline">Sign in</Link>
                </p>
              </div>
            </div>
          )}

          {/* Step 1b: Verification Code Entry. Comes back after a reload
              (12/21); one box that phones can fill from the email. */}
          {step === 1 && codeSent && (
            <div className="card" data-testid="code-screen">
              <div className="text-center mb-5">
                <h2 className="font-display text-2xl font-bold text-white mb-2">Check Your Email</h2>
                {undeliverable ? (
                  <p className="text-red-400" role="alert" data-testid="code-undeliverable">
                    <span className="text-white break-all">{formData.email}</span> could not receive our email.
                    Check the address and correct it below.
                  </p>
                ) : (
                  <p className="text-gg-gray-400" data-testid="code-sent-to">
                    Sent to <span className="text-white break-all">{formData.email}</span>. It can take a minute.
                    Check your spam or junk folder.
                  </p>
                )}
                {emailSuggestion(formData.email) && resumeToken && (
                  <button type="button" onClick={() => changeEmail(emailSuggestion(formData.email)!)} disabled={loading}
                    className="text-gg-pink hover:underline text-sm mt-2 break-all" data-testid="code-suggestion">
                    Did you mean {emailSuggestion(formData.email)}?
                  </button>
                )}
              </div>

              <label htmlFor="signup-code" className="block text-sm font-medium text-gg-gray-300 mb-2 text-center">
                6-digit code
              </label>
              <input
                id="signup-code"
                ref={codeInputRef}
                name="one-time-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={verificationCode}
                onChange={(e) => {
                  const v = cleanCode(e.target.value)
                  const wasWaiting = handleCodeChange(v)
                  // Filled from the phone's suggestion or pasted whole: go on.
                  if (v.length === 6 && (!loading || wasWaiting)) verifyCode(v)
                }}
                onFocus={scrollCodeIntoView}
                onKeyDown={(e) => { if (e.key === 'Enter' && !loading) verifyCode() }}
                className="w-full max-w-xs mx-auto block h-14 bg-gg-gray-900 border border-gg-gray-700 rounded-lg text-center text-3xl font-bold tracking-[0.4em] text-white focus:border-gg-pink focus:outline-none mb-4"
                data-testid="code-input"
              />

              {error && (
                <p className="text-red-400 text-sm text-center mb-3">{error}</p>
              )}
              {sendNote && (
                <p className="text-gg-gray-300 text-sm text-center mb-3" role="status">{sendNote}</p>
              )}

              <button
                onClick={() => verifyCode()}
                disabled={loading}
                className="btn-primary w-full flex items-center justify-center gap-2 mb-3"
              >
                {loading ? <Loader2 size={20} className="animate-spin" /> : <>Verify Code <ArrowRight size={20} /></>}
              </button>

              <div className="flex items-center justify-between gap-3 text-sm" data-testid="code-actions">
                {resendCountdown > 0 ? (
                  <span className="text-gg-gray-400">Resend code in {resendCountdown}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={resendCode}
                    disabled={loading}
                    className="text-gg-pink hover:underline"
                    data-testid="resend-code"
                  >
                    Resend code
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { if (!resumeToken) useDifferentEmail(); else { setError(''); setNewEmail(formData.email) } }}
                  className="text-gg-gray-400 hover:text-white"
                  data-testid="different-email"
                >
                  Use a different email
                </button>
              </div>

              {(newEmail !== null || (undeliverable && resumeToken)) && (
                <div className="mt-4" data-testid="change-email">
                  <label htmlFor="signup-new-email" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                  <input
                    id="signup-new-email"
                    type="email"
                    name="new-email"
                    value={newEmail ?? formData.email}
                    onChange={(e) => { setNewEmail(e.target.value); setError(''); stopWaiting() }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !loading) changeEmail(newEmail ?? formData.email) }}
                    className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white focus:border-gg-pink focus:outline-none mb-3"
                  />
                  {newEmail !== null && emailSuggestion(newEmail) && (
                    <button type="button" onClick={() => setNewEmail(emailSuggestion(newEmail))}
                      className="text-gg-pink hover:underline text-sm mb-3 block break-all">
                      Did you mean {emailSuggestion(newEmail)}?
                    </button>
                  )}
                  <button type="button" onClick={() => changeEmail(newEmail ?? formData.email)} disabled={loading}
                    className="btn-secondary w-full" data-testid="send-to-new-email">
                    Send code to this address
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 2: Plan Selection */}
          {/* Plans could not be read: never guess the switch (owner 12/17). */}
          {(step === 2 || step === 3) && (gate !== 'ok' || planPending) && (
            <div className="card text-center py-10" data-testid="plans-gate">
              {gate === 'loading' || planPending ? (
                <Loader2 size={28} className="animate-spin text-gg-gray-400 mx-auto" aria-label="Loading the plans" />
              ) : (
                <>
                  <Loader2 size={28} className="animate-spin text-gg-gray-400 mx-auto mb-5" />
                  <p className="text-white" data-testid="plans-waiting">{STILL_CONNECTING}</p>
                </>
              )}
            </div>
          )}

          {step === 2 && gate === 'ok' && !planPending && (
            <div className="space-y-6">
              {/* Monthly / Annual (owner 2026-11-06). This is a REAL choice:
                  the selected cycle is what checkout bills. (The 7/31 toggle
                  it replaces was display-only and charged annual regardless.)
                  Management Firm stays annual on today's price; with per-user
                  pricing ON it bills the chosen cycle too. */}
              <div className="flex justify-center">
                <div className="inline-flex bg-gg-gray-800 border border-gg-gray-700 rounded-full p-1">
                  {(['monthly', 'annual'] as const).map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBillingCycle(c)}
                      className={`px-5 py-2 rounded-full text-sm font-semibold transition-colors ${
                        billingCycle === c ? 'bg-gg-pink text-black' : 'text-gg-gray-300 hover:text-white'
                      }`}
                    >
                      {c === 'monthly' ? 'Monthly' : 'Annual'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                {Object.entries(PLANS).map(([key, p]) => (
                  <button
                    key={key}
                    onClick={() => { setSelectedPlan(key as keyof typeof PLANS); setPromoValidation(null) }}
                    className={`w-full text-left bg-gg-gray-800 rounded-2xl p-6 transition-all duration-200 ${
                      selectedPlan === key
                        ? 'border-2 border-white shadow-[0_0_25px_rgba(245,140,222,0.5)]'
                        : 'border border-gg-gray-700 hover:border-gg-gray-500'
                    }`}
                  >
                    {/* Wraps at 320-375 px: price drops under the name
                        instead of pushing the page sideways. */}
                    <div className="flex flex-wrap justify-between items-start gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1 basis-40">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="font-display text-xl font-semibold text-white">{p.name}</h3>
                          <span className="text-gg-pink text-xs font-semibold bg-gg-pink/10 px-2 py-0.5 rounded-full">{trialEligible === false ? tcFor(key).badge : p.trialLabel}</span>
                        </div>
                        <p className="text-gg-gray-400 text-sm">{p.description}</p>
                      </div>
                      {/* First-state price for the chosen cycle, and what each
                          additional state adds. Firm: annual base price. */}
                      <div className="text-right min-w-0 max-w-full">
                        {key === 'firm' && firmPricing.perUser ? (
                          <>
                            <div>
                              <span className="text-2xl font-bold text-white">{money(firmPricing[billingCycle].first)}</span>
                              <span className="text-gg-gray-400 text-sm">/{cycleUnit(billingCycle)} per user</span>
                            </div>
                            <div className="text-gg-gray-400 text-xs mt-0.5">
                              {firmPricing.minUsers}-user minimum &middot; {money(firmPricing[billingCycle].additional)}/{cycleUnit(billingCycle)} for each user after the first {firmPricing.firstUsers} &middot; no limit
                            </div>
                          </>
                        ) : key === 'firm' ? (
                          <>
                            <div>
                              <span className="text-2xl font-bold text-white">${formatPrice((p as typeof PLANS.firm).basePrice)}</span>
                              <span className="text-gg-gray-400 text-sm">/year</span>
                            </div>
                            <div className="text-gg-gray-400 text-xs mt-0.5 sm:whitespace-nowrap">billed annually</div>
                          </>
                        ) : (
                          <>
                            <div>
                              <span className="text-2xl font-bold text-white">
                                ${formatPrice((p as typeof PLANS.basic_state)[billingCycle].first)}
                              </span>
                              <span className="text-gg-gray-400 text-sm">/{cycleUnit(billingCycle)}</span>
                            </div>
                            <div className="text-gg-gray-400 text-xs mt-0.5 sm:whitespace-nowrap">
                              {nationwide
                                ? statePlanPriceNote(true, billingCycle, 0, MAX_STATES)
                                : <>first state &middot; +${formatPrice((p as typeof PLANS.basic_state)[billingCycle].additional)}/{cycleUnit(billingCycle)} each additional</>}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="text-gg-pink text-sm mt-2">{trialEligible === false ? tcFor(key).cardNote : `Start with a ${p.trialDays}-day free trial`}</p>
                    <ul className="mt-3 space-y-2">
                      {planFeatures(key as keyof typeof PLANS, nationwide, firmPerUser).slice(0, 2).map((feature, i) => (
                        <li key={i} className="flex items-center gap-2 text-sm text-gg-gray-300">
                          <Check className="text-gg-pink" size={16} />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </button>
                ))}
              </div>

              {skipConfirmLook && promoBox}
              {skipConfirmLook && tc.chargeNotice && (
                <p className="text-white text-sm text-center font-medium" data-testid="charged-today">{tc.chargeNotice}</p>
              )}

              {formData.email.trim() && (
                <p className="text-center text-sm text-gg-gray-400 break-words">
                  Signing up as {formData.email.trim()}{' '}&middot;{' '}
                  <button type="button" onClick={startOver} className="underline hover:text-white" data-testid="plan-different-email">
                    Use a different email
                  </button>
                </p>
              )}

              {/* Always in view at the bottom of the screen (owner 12/19): on a
                  phone the button used to sit a screen and a half down. */}
              <div className="sticky bottom-0 z-20 -mx-4 px-4 pt-3 pb-3 bg-gg-black/95 backdrop-blur border-t border-gg-gray-800" data-testid="plan-actions">
                {/* In the bar, so it is seen without scrolling (12/28). */}
                {error && (
                  <p className="text-red-400 text-sm text-center mb-3">{error}{signInLink}</p>
                )}
                <div className="flex gap-4">
                  {/* Back goes to the account form only for someone filling
                      it in now; a signed-in person has no form to go back
                      to (lib/signinRoute planStepBack, 12/20). */}
                  {planStepBack(hasSession, formData.email) === 'account_form' && (
                    <button
                      onClick={() => {
                        setStep(1)
                        setCodeSent(false)
                      }}
                      aria-label="Back"
                      className="btn-secondary flex items-center justify-center gap-2 max-sm:px-4"
                    >
                      <ArrowLeft size={20} />
                      <span className="max-sm:hidden">Back</span>
                    </button>
                  )}
                  <button
                    onClick={handleContinue}
                    disabled={!planSwitch.ready || loading || profilePending}
                    className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap max-sm:px-4"
                  >
                    {selectedPlan === 'firm'
                      ? 'Company Info'
                      : !nationwide
                        ? 'Select States'
                        : !skipConfirmLook
                          ? 'Continue'
                          : tc.button}
                    <ArrowRight size={20} />
                  </button>
                </div>
                {skipConfirmLook && tc.assurance && (
                  <p className="mt-2 text-center text-sm text-gg-gray-300" data-testid="trial-assurance">{tc.assurance}</p>
                )}
              </div>
            </div>
          )}

          {/* Step 3: Firm Profile */}
          {step === 3 && gate === 'ok' && selectedPlan === 'firm' && (
            <div className="space-y-6">
              <div className="card">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 rounded-full bg-gg-pink/20 flex items-center justify-center">
                    <Building2 className="text-gg-pink" size={24} />
                  </div>
                  <div>
                    <h3 className="font-display text-xl font-semibold text-white">Company Information</h3>
                    <p className="text-gg-gray-400 text-sm">Tell us about your management firm</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="signup-firm-name" className="block text-sm font-medium text-gg-gray-300 mb-2">Company Name *</label>
                    <input
                      id="signup-firm-name"
                      type="text"
                      name="firmName"
                      value={firmData.firmName}
                      onChange={handleFirmInputChange}
                      className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="Acme Land Management"
                    />
                  </div>

                  <div>
                    <label htmlFor="firmWebsite" className="block text-sm font-medium text-gg-gray-300 mb-2">Website *</label>
                    <input
                      id="firmWebsite"
                      type="text"
                      inputMode="url"
                      autoComplete="url"
                      required
                      aria-required="true"
                      aria-invalid={Boolean(firmFieldErrors.firmWebsite)}
                      name="firmWebsite"
                      value={firmData.firmWebsite}
                      onChange={handleFirmInputChange}
                      onBlur={e => checkFirmField('firmWebsite', e.target.value)}
                      className={`w-full bg-gg-gray-900 border ${firmFieldErrors.firmWebsite ? 'border-red-500' : 'border-gg-gray-700'} rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none`}
                      placeholder="yourfirm.com"
                    />
                    {firmFieldErrors.firmWebsite && (
                      <p className="text-xs text-red-400 mt-1" data-testid="firm-website-error">{firmFieldErrors.firmWebsite}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gg-gray-300 mb-2">Company logo (optional)</label>
                    <div className="flex items-center gap-4">
                      {firmData.firmLogo ? (
                        <img src={firmData.firmLogo} alt="Company logo" className="h-16 w-16 object-contain rounded-lg bg-white p-1" />
                      ) : (
                        <div className="h-16 w-16 rounded-lg bg-gg-gray-900 border border-dashed border-gg-gray-700 flex items-center justify-center text-gg-gray-500 text-xs">No logo</div>
                      )}
                      <div className="flex-1">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/gif,image/webp"
                          onChange={handleFirmLogoFile}
                          className="block w-full text-sm text-gg-gray-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-gg-gray-700 file:text-white hover:file:bg-gg-gray-600"
                        />
                        <p className="text-xs text-gg-gray-500 mt-1">PNG or JPG. Shown on your team's reports and in the app. You can change it later from your account.</p>
                        {firmData.firmLogo && (
                          <button type="button" onClick={() => setFirmData(prev => ({ ...prev, firmLogo: '' }))} className="text-xs text-gg-pink hover:underline mt-1">Remove</button>
                        )}
                        {firmLogoError && <p className="text-xs text-red-400 mt-1">{firmLogoError}</p>}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="firmPhone" className="block text-sm font-medium text-gg-gray-300 mb-2">Phone *</label>
                    <input
                      id="firmPhone"
                      type="tel"
                      autoComplete="tel"
                      required
                      aria-required="true"
                      aria-invalid={Boolean(firmFieldErrors.firmPhone)}
                      name="firmPhone"
                      value={firmData.firmPhone}
                      onChange={handleFirmInputChange}
                      onBlur={e => checkFirmField('firmPhone', e.target.value)}
                      className={`w-full bg-gg-gray-900 border ${firmFieldErrors.firmPhone ? 'border-red-500' : 'border-gg-gray-700'} rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none`}
                      placeholder="(555) 123-4567"
                    />
                    {firmFieldErrors.firmPhone && (
                      <p className="text-xs text-red-400 mt-1" data-testid="firm-phone-error">{firmFieldErrors.firmPhone}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="signup-firm-address" className="block text-sm font-medium text-gg-gray-300 mb-2">Address *</label>
                    <input
                      id="signup-firm-address"
                      type="text"
                      name="firmAddress"
                      value={firmData.firmAddress}
                      onChange={handleFirmInputChange}
                      className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="123 Main St"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="signup-firm-city" className="block text-sm font-medium text-gg-gray-300 mb-2">City *</label>
                      <input
                        id="signup-firm-city"
                        type="text"
                        name="firmCity"
                        value={firmData.firmCity}
                        onChange={handleFirmInputChange}
                        className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                        placeholder="Springfield"
                      />
                    </div>
                    <div>
                      <label htmlFor="signup-firm-state" className="block text-sm font-medium text-gg-gray-300 mb-2">State *</label>
                      <select
                        id="signup-firm-state"
                        name="firmState"
                        value={firmData.firmState}
                        onChange={handleFirmInputChange}
                        className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-[#1a1a1a] focus:border-gg-pink focus:outline-none"
                      >
                        <option value="">Select...</option>
                        {US_STATES.map(state => (
                          <option key={state} value={state}>{state}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="signup-firm-zip" className="block text-sm font-medium text-gg-gray-300 mb-2">ZIP *</label>
                      <input
                        id="signup-firm-zip"
                        type="text"
                        name="firmZip"
                        value={firmData.firmZip}
                        onChange={handleFirmInputChange}
                        className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                        placeholder="62704"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Promo Code */}
              <div className="card">
                <h3 className="text-lg font-semibold text-white mb-4">Promo Code</h3>
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromoValidation(null) }}
                    className="flex-1 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none uppercase"
                    placeholder="Enter promo code"
                  />
                  <button
                    onClick={validatePromoCode}
                    disabled={validatingPromo || !promoCode.trim()}
                    className="btn-secondary px-6 disabled:opacity-50"
                  >
                    {validatingPromo ? 'Checking...' : 'Apply'}
                  </button>
                </div>
                {promoValidation?.valid && (
                  <div className="mt-3 flex items-center gap-2 text-green-400 text-sm">
                    <span>✓</span>
                    <span>
                      {promoValidation.description || (
                        promoValidation.discount_type === 'percent_off'
                          ? `${promoValidation.discount_value}% off applied!`
                          : `$${promoValidation.discount_value} off applied!`
                      )}
                    </span>
                  </div>
                )}
                {promoValidation && !promoValidation.valid && (
                  <p className="mt-3 text-red-400 text-sm">{promoValidation.error || 'Invalid promo code'}</p>
                )}
              </div>

              {error && (
                <p className="text-red-400 text-sm text-center">{error}{signInLink}</p>
              )}

              <div className="flex gap-4">
                <button
                  onClick={() => setStep(2)}
                  className="btn-secondary flex items-center justify-center gap-2"
                >
                  <ArrowLeft size={20} />
                  Back
                </button>
                <button
                  onClick={handleContinue}
                  className="btn-primary flex-1 flex items-center justify-center gap-2"
                >
                  Add Team Members
                  <ArrowRight size={20} />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Territory Selection (for non-firm plans) */}
          <NeighborStatesUpsell
            open={!nationwide && !!upsellFor}
            homeState={upsellFor || ''}
            selected={selectedAreas.map(a => a.state)}
            maxStates={MAX_STATES}
            addPriceLabel={upsellPriceLabel}
            onToggle={toggleUpsellState}
            onClose={() => setUpsellFor(null)}
          />

          {step === 3 && gate === 'ok' && selectedPlan !== 'firm' && (
            <div className="space-y-6">
              {/* Nationwide (CONTRACT §1): no states to pick. One plan for every
                  state; the checkout carries the home state. */}
              {nationwide ? (
              <div className="card">
                <h3 className="font-display text-xl font-semibold text-white mb-2">
                  {PLANS[selectedPlan as 'basic_state' | 'premium_state'].name}: every U.S. state
                </h3>
                <p className="text-gg-gray-400 text-sm mb-6">
                  Every county in every state is included. There are no states to pick.
                </p>
                {homeStateKnown ? (
                  <div className="flex items-center gap-3 bg-gg-gray-900 rounded-lg px-4 py-3">
                    <MapPin size={18} className="text-gg-pink" />
                    <span className="text-gg-gray-400 text-sm">Home state</span>
                    <span className="text-white ml-auto">{formData.homeState || getStateFullName(profileHomeState || '')}</span>
                  </div>
                ) : (
                  <div>
                    <label id="signup-your-home-state-label" className="block text-sm font-medium text-gg-gray-300 mb-2">Your home state</label>
                    <div className="relative">
                      <button
                        id="signup-your-home-state-button"
                        aria-labelledby="signup-your-home-state-label signup-your-home-state-button"
                        aria-expanded={showHomePick}
                        type="button"
                        onClick={() => setShowHomePick(!showHomePick)}
                        className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-left text-[#1a1a1a] flex items-center justify-between focus:border-gg-pink focus:outline-none"
                      >
                        <span className={pickedHomeState ? '' : 'text-gray-400'}>{pickedHomeState || 'Select your home state...'}</span>
                        <ChevronDown size={20} className={`text-gray-400 transition-transform ${showHomePick ? 'rotate-180' : ''}`} />
                      </button>
                      {showHomePick && (
                        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                          {US_STATES.map(state => (
                            <button
                              key={state}
                              type="button"
                              onClick={() => { setPickedHomeState(state); setShowHomePick(false); setError('') }}
                              className="w-full px-4 py-3 text-left text-black hover:bg-gray-100 transition-colors"
                            >
                              {state}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <label htmlFor="signup-your-home-county" className="block text-sm font-medium text-gg-gray-300 mb-2 mt-4">Your home county</label>
                    <select
                      id="signup-your-home-county"
                      value={pickedHomeCounty}
                      onChange={(e) => { setPickedHomeCounty(e.target.value); setError('') }}
                      disabled={!pickedHomeState}
                      data-testid="signup-home-county"
                      className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-[#1a1a1a] focus:border-gg-pink focus:outline-none disabled:opacity-60"
                    >
                      <option value="">{pickedHomeState ? 'Select your home county...' : 'Select state first'}</option>
                      {pickedCounties.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}
                <div className="mt-6 pt-6 border-t border-gg-gray-700 flex justify-between items-center">
                  <span className="text-gg-gray-400">{tc.priceLabel}</span>
                  <div className="text-right">
                    <span className="text-2xl font-bold text-white">${calculatePrice()}</span>
                    <span className="text-gg-gray-400 text-sm">/{billingCycle === 'monthly' ? 'month' : 'year'}</span>
                  </div>
                </div>
              </div>
              ) : (
              <div className="card">
                <h3 className="font-display text-xl font-semibold text-white mb-2">
                  Select Your States
                </h3>
                <p className="text-gg-gray-400 text-sm mb-6">
                  Choose the states you want full access to. All counties in selected states will be included. Up to 5 states.
                </p>

                <div className="mb-4">
                  <label htmlFor="signup-select-state" className="block text-sm font-medium text-gg-gray-300 mb-2">
                    Select State
                  </label>
                  <div className="relative">
                    {/* Matches the text inputs on these forms (owner,
                        2026-07-31). globals.css gives every <input id="signup-select-state"> a white
                        background with #1a1a1a text and a #d1d5db border —
                        this control is a <button>, so it never picked that
                        up and stayed dark next to the white Promo Code box.
                        Values below are copied from that rule so the two
                        read as the same control. */}
                    <button
                      onClick={() => setShowStateDropdown(!showStateDropdown)}
                      className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-left text-[#1a1a1a] flex items-center justify-between focus:border-gg-pink focus:outline-none"
                    >
                      <span className="text-gray-400">
                        Add a state...
                      </span>
                      <ChevronDown size={20} className={`text-gray-400 transition-transform ${showStateDropdown ? 'rotate-180' : ''}`} />
                    </button>
                    
                    {showStateDropdown && (
                      <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                        {loadingStates ? (
                          <div className="px-4 py-3 text-gray-600 flex items-center gap-2">
                            <Loader2 size={16} className="animate-spin" />
                            Loading states...
                          </div>
                        ) : availableStates.length === 0 ? (
                          <div className="px-4 py-3 text-gray-600">No states available</div>
                        ) : (
                          availableStates.map(state => (
                            <button
                              key={state}
                              onClick={() => {
                                pickFirstOrAdd(state)
                                setShowStateDropdown(false)
                              }}
                              className="w-full px-4 py-3 text-left text-black hover:bg-gray-100 transition-colors"
                            >
                              {state}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Selected states live INSIDE this card, directly under the
                    dropdown (owner, 2026-07-31) — having them in a separate
                    card below read as an unrelated section. */}
                {selectedAreas.length > 0 && (
                <div className="mt-6 pt-6 border-t border-gg-gray-700">
                  <h4 className="font-medium text-white mb-4">Selected States</h4>
                  <div className="space-y-2">
                    {selectedAreas.map((area, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between bg-gg-gray-900 rounded-lg px-4 py-3"
                      >
                        <div className="flex items-center gap-3">
                          <MapPin size={18} className="text-gg-pink" />
                          <span className="text-white">{area.state}</span>
                        </div>
                        <button
                          onClick={() => removeArea(index)}
                          className="text-gg-gray-500 hover:text-red-400 transition-colors"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    ))}
                  </div>
                  
                  <div className="mt-4 pt-4 border-t border-gg-gray-700">
                    <div className="flex justify-between items-center">
                      <span className="text-gg-gray-400">
                        {selectedAreas.length} {selectedAreas.length === 1 ? 'state' : 'states'} selected
                      </span>
                      <div className="text-right">
                        <span className="text-2xl font-bold text-white">${calculatePrice()}</span>
                        <span className="text-gg-gray-400 text-sm">/{billingCycle === 'monthly' ? 'month' : 'year'}</span>
                      </div>
                    </div>
                  </div>
                </div>
                )}
              </div>
              )}

              {promoBox}

              {tc.chargeNotice && (
                <p className="text-white text-sm text-center font-medium" data-testid="charged-today">{tc.chargeNotice}</p>
              )}
              {error && (
                <p className="text-red-400 text-sm text-center">{error}{signInLink}</p>
              )}

              <div className="sticky bottom-0 z-20 -mx-4 px-4 pt-3 pb-3 bg-gg-black/95 backdrop-blur border-t border-gg-gray-800" data-testid="confirm-actions">
                <div className="flex gap-4">
                  <button
                    onClick={() => setStep(2)}
                    aria-label="Back"
                    className="btn-secondary flex items-center justify-center gap-2 max-sm:px-4"
                  >
                    <ArrowLeft size={20} />
                    <span className="max-sm:hidden">Back</span>
                  </button>
                  <button
                    onClick={handleContinue}
                    disabled={!planSwitch.ready || (nationwide ? !homeStateAbbr : selectedAreas.length === 0)}
                    className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap max-sm:px-4"
                  >
                    {tc.button}
                    <ArrowRight size={20} />
                  </button>
                </div>
                {tc.assurance && (
                  <p className="mt-2 text-center text-sm text-gg-gray-300" data-testid="trial-assurance">{tc.assurance}</p>
                )}
              </div>
            </div>
          )}

          {/* Step 4: Team Setup (for firm plans) */}
          {step === 4 && selectedPlan === 'firm' && (
            <div className="space-y-6">
              <div className="card">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 rounded-full bg-gg-pink/20 flex items-center justify-center">
                    <Users className="text-gg-pink" size={24} />
                  </div>
                  <div>
                    <h3 className="font-display text-xl font-semibold text-white">Add Team Members</h3>
                    <p className="text-gg-gray-400 text-sm">
                      {firmPricing.perUser
                        ? `You pay for each user (at least ${firmPricing.minUsers}), and you can add as many as you need.`
                        : 'Your plan includes 3 users (1 admin + 2 team members)'}
                    </p>
                  </div>
                </div>

                {firmPricing.perUser ? (
                <div className="bg-gg-gray-900 rounded-lg p-4 mb-6">
                  <div className="flex justify-between items-center">
                    <span className="text-gg-gray-300">Users (you + your team)</span>
                    <span className="text-white font-semibold">{1 + teamMembers.length}</span>
                  </div>
                </div>
                ) : (
                <div className="bg-gg-gray-900 rounded-lg p-4 mb-6">
                  <div className="flex justify-between items-center">
                    <span className="text-gg-gray-300">Users</span>
                    <span className="text-white font-semibold">
                      {1 + teamMembers.length} / {3 + additionalSeats}
                    </span>
                  </div>
                  <div className="mt-2 h-2 bg-gg-gray-700 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gg-pink transition-all"
                      style={{ width: `${((1 + teamMembers.length) / (3 + additionalSeats)) * 100}%` }}
                    />
                  </div>
                </div>
                )}

                {teamMembers.length > 0 && (
                  <div className="space-y-2 mb-6">
                    {teamMembers.map((member, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between bg-gg-gray-900 rounded-lg px-4 py-3"
                      >
                        <div>
                          <p className="text-white">{member.firstName} {member.lastName}</p>
                          <p className="text-gg-gray-400 text-sm">{member.email}</p>
                        </div>
                        <button
                          onClick={() => removeTeamMember(index)}
                          className="text-gg-gray-500 hover:text-red-400 transition-colors"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {showAddMember ? (
                  <div className="border border-gg-gray-700 rounded-lg p-4 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="signup-first-name-2" className="block text-sm font-medium text-gg-gray-300 mb-2">First Name</label>
                        <input
                          id="signup-first-name-2"
                          type="text"
                          name="firstName"
                          value={newMember.firstName}
                          onChange={handleNewMemberChange}
                          className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                          placeholder="Jane"
                        />
                      </div>
                      <div>
                        <label htmlFor="signup-last-name-2" className="block text-sm font-medium text-gg-gray-300 mb-2">Last Name</label>
                        <input
                          id="signup-last-name-2"
                          type="text"
                          name="lastName"
                          value={newMember.lastName}
                          onChange={handleNewMemberChange}
                          className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                          placeholder="Smith"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="signup-email-2" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                      <input
                        id="signup-email-2"
                        type="email"
                        name="email"
                        value={newMember.email}
                        onChange={handleNewMemberChange}
                        className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                        placeholder="jane@example.com"
                      />
                      <p className="text-gg-gray-500 text-xs mt-1">They&apos;ll receive an email invitation to set up their own password</p>
                    </div>
                    <div>
                      <label htmlFor="signup-cell-phone" className="block text-sm font-medium text-gg-gray-300 mb-2">Cell Phone</label>
                      <input
                        id="signup-cell-phone"
                        type="tel"
                        value={newMember.phone}
                        onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })}
                        className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                        placeholder="(555) 123-4567"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setShowAddMember(false)
                          setNewMember({ email: '', firstName: '', lastName: '', phone: '' })
                          setError('')
                        }}
                        className="btn-secondary flex-1"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={addTeamMember}
                        className="btn-primary flex-1"
                      >
                        Add Member
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowAddMember(true)}
                    disabled={!firmPricing.perUser && teamMembers.length >= 2 + additionalSeats}
                    className="btn-secondary w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Plus size={18} />
                    Add Team Member
                  </button>
                )}

                {/* Per-user firms (owner 12/16): no users bought ahead; the
                    Order Summary prices the users entered. Today's plan keeps
                    its extra-users stepper. */}
                {!firmPricing.perUser && (
                <div className="mt-6 pt-6 border-t border-gg-gray-700">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-white font-medium">Need more users?</p>
                      <p className="text-gg-gray-400 text-sm">${formatPrice(PLANS.firm.additionalUserPrice / 12)}/user/month</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setAdditionalSeats(Math.max(0, additionalSeats - 1))}
                        disabled={additionalSeats === 0}
                        className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-50 btn-fill-gray"
                      >
                        -
                      </button>
                      <span className="text-white font-semibold w-8 text-center">{additionalSeats}</span>
                      <button
                        onClick={() => setAdditionalSeats(Math.min(MAX_ADDITIONAL_SEATS, additionalSeats + 1))}
                        disabled={additionalSeats >= MAX_ADDITIONAL_SEATS}
                        className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-50 btn-fill-gray"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
                )}
              </div>

              <div className="card">
                <h4 className="font-medium text-white mb-4">Order Summary</h4>
                {firmPricing.perUser ? (
                <div className="space-y-2 text-sm">
                  {firmLines(firmUsers, billingCycle, firmPricing).map(line => (
                    <div key={line.label} className="flex justify-between">
                      <span className="text-gg-gray-400">{line.label}: {line.quantity} × {money(line.unitPrice, { cents: true })}/{cycleUnit(billingCycle)}</span>
                      <span className="text-white">{money(line.amount, { cents: true })}/{cycleUnit(billingCycle)}</span>
                    </div>
                  ))}
                  {firmUsers < firmPricing.minUsers && (() => {
                    const l = firmLines(firmUsers, billingCycle, firmPricing)[0]
                    return (
                      <p className="text-gg-gray-400 text-xs" data-testid="firm-minimum-note">
                        Firm plans are billed for at least {firmPricing.minUsers} users: {l.quantity} × {money(l.unitPrice, { cents: true })}/{cycleUnit(billingCycle)} = {money(l.amount, { cents: true })}/{cycleUnit(billingCycle)}. Your next user costs nothing extra.
                      </p>
                    )
                  })()}
                  <div className="pt-2 border-t border-gg-gray-700 flex justify-between">
                    <span className="text-white font-semibold">{trialEligible === false ? 'Total charged today' : `Total after ${PLANS.firm.trialDays} days free`}</span>
                    <div className="text-right">
                      <span className="text-2xl font-bold text-white">${calculatePrice()}</span>
                      <span className="text-gg-gray-400 text-sm">/{billingCycle === 'monthly' ? 'month' : 'year'}</span>
                    </div>
                  </div>
                </div>
                ) : (
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gg-gray-400">Management Firm Base Plan</span>
                    <span className="text-white">${formatPrice(PLANS.firm.basePrice, { cents: true })}/yr</span>
                  </div>
                  {additionalSeats > 0 && (
                    <div className="flex justify-between">
                      <span className="text-gg-gray-400">{additionalSeats} Additional User(s)</span>
                      <span className="text-white">${formatPrice(additionalSeats * PLANS.firm.additionalUserPrice, { cents: true })}/yr</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gg-gray-700 flex justify-between">
                    <span className="text-white font-semibold">Total</span>
                    <div className="text-right">
                      <span className="text-2xl font-bold text-white">${calculatePrice()}</span>
                      <span className="text-gg-gray-400 text-sm">/year</span>
                    </div>
                  </div>
                </div>
                )}
              </div>

              {tc.chargeNotice && (
                <p className="text-white text-sm text-center font-medium" data-testid="charged-today">{tc.chargeNotice}</p>
              )}
              {error && (
                <p className="text-red-400 text-sm text-center">{error}{signInLink}</p>
              )}

              <div className="flex gap-4">
                <button
                  onClick={() => setStep(3)}
                  className="btn-secondary flex items-center justify-center gap-2"
                >
                  <ArrowLeft size={20} />
                  Back
                </button>
                <button
                  onClick={handleContinue}
                  disabled={!planSwitch.ready}
                  className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {tc.button}
                  <ArrowRight size={20} />
                </button>
              </div>

              <p className="text-center text-gg-gray-500 text-sm">
                You can add more team members later from your account settings
              </p>
            </div>
          )}

          {/* Step 4/5: Processing */}
          {((step === 4 && selectedPlan !== 'firm') || step === 5) && (
            <div className="card text-center py-12">
              <Loader2 size={48} className="animate-spin text-gg-pink mx-auto mb-6" />
              <h3 className="font-display text-xl font-semibold text-white mb-2">
                Setting Up Your Account
              </h3>
              <p className="text-gg-gray-400">
                {loading ? 'Please wait while we create your account...' : 'Redirecting to payment...'}
              </p>
              {error && (
                <div className="mt-6">
                  <p className="text-red-400 text-sm mb-4">{error}</p>
                  <button
                    onClick={() => setStep(selectedPlan === 'firm' ? 4 : skipConfirm ? 2 : 3)}
                    className="btn-secondary"
                  >
                    Back
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}

export default function SignUpPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <div className="text-white">Loading...</div>
      </div>
    }>
      <SignUpContent />
    </Suspense>
  )
}
