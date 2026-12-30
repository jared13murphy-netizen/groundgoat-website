'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { askAgainIfBusy, isStopped, keepTrying, noAnswer, sendOnce, LOST_ANSWER_TEAM, WAITING_FOR_CONNECTION } from '@/lib/keepTrying'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Loader2, Users, UserPlus, Trash2, Mail, Check, AlertCircle, Crown, Shield, Pencil } from 'lucide-react'
import { money } from '@/lib/planSwitch'
import {
  readFirmBill, showsBill, usesInviteAndPay, billLineText, billAddsUp, removalNote, removedMessage, removalKeepsMinimum, nextBillText, readAddUserOffer, addUserOfferText, userCap, userCapText, readSeatNotices, type FirmBill, type SeatPaymentNotice,
  memberStatusChip, inviteResultMessage, billSummaryRows, teamCountText } from '@/lib/firmTeamBill'
import { billDate } from '@/lib/billDate'
import { firmPaymentProblem } from '@/lib/firmPayment'
import FirmPaymentBanner from '@/components/FirmPaymentBanner'
import FirmPayMethod from '@/components/FirmPayMethod'
import FirmBackupPayMethod from '@/components/FirmBackupPayMethod'
import { cancelledTrialUsersText, readAddUserQuote, quoteText, quoteIsStale, quoteInviteField, quoteFromRejection, type AddUserQuote } from '@/lib/addUserQuote'
import { readQuoteChanged } from '@/lib/quoteChanged'
import DialogKeys from '@/components/DialogKeys'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

interface TeamMember {
  id: string
  email: string
  first_name: string
  last_name: string
  account_type: string
  created_at: string
  is_active: boolean
  // Whether they have ever signed in. Until now every member on this page
  // looked identical, so an admin could not tell a colleague who is working
  // from one whose invite never arrived — a Fortress Bank seat sat unused for
  // eight days before anyone noticed.
  has_signed_in?: boolean
  invite_expires_at?: string | null
}

const cycleShort = (c: string | undefined) => (c === 'monthly' ? 'mo' : 'yr')

export default function TeamPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<any>(null)
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([])
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [memberPendingRemoval, setMemberPendingRemoval] = useState<TeamMember | null>(null)
  const [maxSeats, setMaxSeats] = useState(3)
  // Seat pricing comes from the API (annual firms pay $119.88/yr per extra
  // user, grandfathered monthly firms $9.99/mo). The page used to hard-code
  // "$9.99/mo" and only offered one seat at a time — David Looman
  // (MidAmerica, in trial) was told "User limit reached" and gave up.
  const [seatPriceLabel, setSeatPriceLabel] = useState('$119.88/yr')
  // null = no user limit (per-user pricing, CONTRACT §7).
  const [maxTotalUsers, setMaxTotalUsers] = useState<number | null>(10)
  // Price of the next user added, per cycle (server).
  const [seatPrice, setSeatPrice] = useState<number | null>(null)
  // The firm is in its 30 days free (Team API subscription_status).
  const [trialing, setTrialing] = useState(false)
  const [bill, setBill] = useState<FirmBill | null>(null)
  const [trialEnd, setTrialEnd] = useState<string | null>(null)
  const [trialCancelled, setTrialCancelled] = useState(false)  // cancelled, on until trialEnd: nothing is billed
  // The server's own reading (12/28): a cancelled plan's end, and a plan that is over.
  const [planEndText, setPlanEndText] = useState<string | null>(null)
  const [planEnded, setPlanEnded] = useState(false)
  const [paymentProblem, setPaymentProblem] = useState(false)
  // A failed seat payment that took a user back (Team seat_payment_notices).
  const [seatNotices, setSeatNotices] = useState<SeatPaymentNotice[]>([])
  const [dismissingId, setDismissingId] = useState<string | null>(null)
  const dismissSeatNotice = async (id: string) => {
    setDismissingId(id)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/firms/seat-payment-notices/${encodeURIComponent(id)}/dismiss`, { method: 'POST' })
      if (res.ok || res.status === 404) setSeatNotices((prev) => prev.filter((n) => n.id !== id))
      else setError('The notice did not close.')
    } catch {
      setError('The notice did not close.')
    } finally {
      setDismissingId(null)
    }
  }
  // Add-user price: asked of the server when the dialog opens (never on page
  // load); its quote_ts goes back with the invite (lib/addUserQuote).
  const [quote, setQuote] = useState<{ q: AddUserQuote; at: number } | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [quoteNotice, setQuoteNotice] = useState('')
  // The add-user window is open: the price is asked again by itself until it
  // answers, and stops when the window closes.
  const quoteOpen = useRef(false)
  const onPage = useRef(true)
  useEffect(() => { onPage.current = true; return () => { onPage.current = false; quoteOpen.current = false } }, [])
  const heldUntilOnline = { alive: () => onPage.current, onWaiting: () => setError(WAITING_FOR_CONNECTION) }
  const loadQuote = useCallback(async (): Promise<AddUserQuote | null> => {
    setQuoteLoading(true)
    setQuoteError('')
    try {
      const res = await keepTrying(async () => askAgainIfBusy(await fetchWithAuth(`${API_URL}/api/firms/add-user-quote`)),
        { alive: () => quoteOpen.current })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body && typeof body.detail === 'string' ? body.detail : 'The price could not be read just now.')
      const q = readAddUserQuote(body)
      if (!q) throw new Error('The price could not be read just now.')
      setQuote({ q, at: Date.now() })
      return q
    } catch (err: any) {
      setQuote(null)
      if (isStopped(err)) return null
      setQuoteError(err?.message || 'The price could not be read just now.')
      return null
    } finally {
      setQuoteLoading(false)
    }
  }, [])
  // Quote when the add-user dialog opens (never on page load); forget it
  // when the dialog closes. Same invite-and-pay rule as the page below.
  // Also in the price-change window: the dialog says what one more user costs now and after.
  const quoteWanted = showInviteModal && (usesInviteAndPay(bill) || !!bill?.addUserOffer)
  useEffect(() => {
    quoteOpen.current = showInviteModal
    if (quoteWanted) { void loadQuote() }
    if (!showInviteModal) { setQuote(null); setQuoteError(''); setQuoteNotice('') }
  }, [quoteWanted, showInviteModal, loadQuote])
  const [showSeatsModal, setShowSeatsModal] = useState(false)
  const [seatsToAdd, setSeatsToAdd] = useState(1)
  const [upgradingSeats, setUpgradingSeats] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  
  const [inviteForm, setInviteForm] = useState({
    email: '',
    firstName: '',
    lastName: '',
    phone: '',
  })

  useEffect(() => {
    const token = safeStorage.get('auth_token')
    if (!token) {
      router.push('/signin')
      return
    }
    
    const cachedUser = safeStorage.get('user')
    if (cachedUser) {
      const userData = JSON.parse(cachedUser)
      setUser(userData)
      
      // Only firm_admin can access this page
      if (userData.account_type !== 'firm_admin') {
        router.push('/account')
        return
      }
    }
    
    fetchTeamMembers(token)
  }, [router])

  const fetchTeamMembers = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/api/firms/team`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      
      if (response.ok) {
        const data = await response.json()
        setTeamMembers(Array.isArray(data?.members) ? data.members : Array.isArray(data) ? data : [])
        if (data.max_seats) setMaxSeats(data.max_seats)
        if (data.seat_price_label) setSeatPriceLabel(data.seat_price_label)
        if (data.max_total_users === null) setMaxTotalUsers(null)
        else if (data.max_total_users) setMaxTotalUsers(data.max_total_users)
        setSeatPrice(typeof data.seat_price === 'number' ? data.seat_price : null)
        setBill(readFirmBill(data.pricing))
        setTrialEnd(data.trial_end || null)
        setTrialCancelled(data.trial_cancelled === true)
        setPlanEndText(data.plan_end_text || null)
        setPlanEnded(data.plan_ended === true)
        setPaymentProblem(firmPaymentProblem(data?.subscription_status, data?.payment_failed))
        setTrialing(data?.subscription_status === 'trialing')
        setSeatNotices(readSeatNotices(data?.seat_payment_notices))
      } else if (response.status === 404) {
        // Endpoint doesn't exist yet - show empty state
        setTeamMembers([])
      }
    } catch (err) {
      console.error('Failed to fetch team:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setInviting(true)
    setError('')
    setSuccess('')

    const token = safeStorage.get('auth_token')
    if (!token) {
      router.push('/signin')
      return
    }

    // Owner 11/2: every user needs a cell phone, no matter the plan.
    if (inviteForm.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) {
      setError('A 10-digit cell phone number is required for every user')
      setInviting(false)
      return
    }
    // An old quote is asked again and shown before anything is charged.
    // The admin only ever confirms a figure that is on screen and fresh.
    const q = quote?.q ?? null
    if (inviteAndPay && (!quote || quoteIsStale(quote.at, Date.now()))) {
      const before = quote?.q.chargeNow ?? null
      const fresh = await loadQuote()
      setQuoteNotice(fresh
        ? (fresh.chargeNow !== before
          ? 'The price was updated. Check it, then press the button again.'
          : 'The price was checked again. Press the button again to add.')
        : '')
      setInviting(false)
      return
    }
    if (inviteAndPay && (!q || !quoteText(q, {}).canAdd)) { setInviting(false); return }
    setQuoteNotice('')
    try {
      // Create the user account as firm_user
      const response = await sendOnce(() => fetch(`${API_URL}/api/firms/invite`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          email: inviteForm.email,
          first_name: inviteForm.firstName,
          last_name: inviteForm.lastName,
          phone: inviteForm.phone.trim(),
          ...(inviteAndPay ? quoteInviteField(q) : {}),
        })
      }), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        // 409 quote_changed: the fresh quote comes in the body; it is shown
        // and the admin must confirm again (nothing was charged).
        const changed = readQuoteChanged(response.status, data)
        if (changed) {
          const fresh = quoteFromRejection(data)
          if (fresh) setQuote({ q: fresh, at: Date.now() }); else await loadQuote()
          setQuoteNotice(changed.detail)
          return
        }
        // 402: the card was declined; the server added no one (CONTRACT §7).
        if (response.status === 402) {
          throw new Error(typeof data.detail === 'string' && data.detail
            ? data.detail
            : 'Your card was declined, so no one was added and nothing was charged. Update your card under Subscription.')
        }
        throw new Error(data.detail || 'No one was added.')
      }

      const added = await response.json().catch(() => ({}))
      setSuccess(inviteResultMessage(inviteForm.firstName, added))
      setShowInviteModal(false)
      setInviteForm({ email: '', firstName: '', lastName: '', phone: '' })
      
      // Refresh team list
      fetchTeamMembers(token)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) { fetchTeamMembers(token); setError(LOST_ANSWER_TEAM); return }
      setError(err.message || 'No one was added.')
    } finally {
      setInviting(false)
    }
  }

  // CORRECTING A TYPO'D EMAIL.
  // The admin types a colleague's address from memory and gets it wrong, and
  // until now nothing in the product could fix it — this page offered only
  // "add" and "delete", a member cannot change their own email and neither can
  // a Ground Goat admin. A Bank Fortress member spent eight days locked out of
  // a seat his firm was paying for because of one wrong address.
  const [memberBeingEdited, setMemberBeingEdited] = useState<TeamMember | null>(null)
  const [editEmail, setEditEmail] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState('')
  const [editNote, setEditNote] = useState('')

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!memberBeingEdited) return
    setSavingEdit(true)
    setEditError('')
    try {
      const res = await fetchWithAuth(`${API_URL}/api/firms/team/${memberBeingEdited.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: editEmail.trim() }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setEditError(body.detail || 'Could not update that email address.')
        return
      }
      setMemberBeingEdited(null)
      setEditNote(body.invite_resent
        ? `Updated. A new invitation is on its way to ${body.email}.`
        : `Updated to ${body.email}.`)
      const tok = localStorage.getItem('auth_token')
      if (tok) await fetchTeamMembers(tok)
    } catch {
      setEditError('That did not go through.')
    } finally {
      setSavingEdit(false)
    }
  }

  // SENDING THE INVITE AGAIN.
  // Owner, 2026-08-31: a Fortress Bank member deleted the invite email during
  // signup. This page could add a member and delete a member and nothing in
  // between, so the only ways back were to delete the seat (losing the row) or
  // to change the email to something else and back, which re-issues the invite
  // as a side effect of the wrong operation.
  const [resendingId, setResendingId] = useState<string | null>(null)
  // THE ANSWER HAS TO APPEAR WHERE THE BUTTON IS. The success/error banner
  // sits at the top of the page, above the plan card and the whole member
  // list — a firm admin pressing Resend on the third member never sees it
  // and reports that nothing happened, which is exactly what happened on
  // 2026-08-31. This keeps the outcome on the member's own row.
  const [resendResult, setResendResult] = useState<Record<string, { ok: boolean; text: string }>>({})

  const handleResendInvite = async (member: TeamMember) => {
    setResendingId(member.id)
    setError('')
    setSuccess('')
    setResendResult((r) => ({ ...r, [member.id]: { ok: true, text: 'Sending…' } }))
    try {
      const res = await fetchWithAuth(
        `${API_URL}/api/firms/team/${member.id}/resend-invite`, { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = body.detail || 'Could not send that invitation.'
        setError(msg)
        setResendResult((r) => ({ ...r, [member.id]: { ok: false, text: msg } }))
        return
      }
      // "Sent again" and "your old link had run out, here is a new one" are
      // different things to the person receiving it, so the admin is told
      // which one went.
      const msg = body.new_link
        ? `Their old invitation had expired — a fresh one is on its way to ${body.email}.`
        : `Invitation sent again to ${body.email}.`
      setSuccess(msg)
      setResendResult((r) => ({ ...r, [member.id]: { ok: true, text: msg } }))
      const tok = localStorage.getItem('auth_token')
      if (tok) await fetchTeamMembers(tok)
    } catch {
      const msg = 'That did not go through.'
      setError(msg)
      setResendResult((r) => ({ ...r, [member.id]: { ok: false, text: msg } }))
    } finally {
      setResendingId(null)
    }
  }

  const handleRemoveMember = async (memberId: string) => {
    const token = safeStorage.get('auth_token')
    if (!token) {
      router.push('/signin')
      return
    }

    setRemovingId(memberId)
    setError('')

    try {
      const response = await sendOnce(() => fetch(`${API_URL}/api/firms/team/${memberId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      }), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.detail || 'This person was not removed.')
      }

      const removed = await response.json().catch(() => ({}))
      setSuccess(removedMessage(removed?.bill_drops_on, billDate, removed?.next_bill, { trialing, trialCancelled, keptMinimum: removalKeepsMinimum(bill) ? bill.minUsers : null }))
      fetchTeamMembers(token)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) { fetchTeamMembers(token); setError(LOST_ANSWER_TEAM); return }
      setError(err.message || 'This person was not removed.')
    } finally {
      setRemovingId(null)
      setMemberPendingRemoval(null)
    }
  }

  const handleUpgradeSeats = async (seats: number) => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }

    setUpgradingSeats(true)
    setError('')
    setSuccess('')

    try {
      const response = await sendOnce(() => fetch(`${API_URL}/api/firms/upgrade-seats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ additional_seats: seats })
      }), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.detail || 'No users were added.')
      }

      const data = await response.json()
      setSuccess(data.message || `Added ${seats} user${seats === 1 ? '' : 's'}.`)
      setMaxSeats(data.max_users || maxSeats + seats)
      setShowSeatsModal(false)
      fetchTeamMembers(token)
      // They came here to invite someone — go straight to the invite form.
      setShowInviteModal(true)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) { fetchTeamMembers(token); setError(LOST_ANSWER_TEAM); return }
      setError(err.message || 'No users were added.')
    } finally {
      setUpgradingSeats(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-gg-pink" />
      </div>
    )
  }

  // Check if user is firm admin
  if (user?.account_type !== 'firm_admin') {
    return (
      <div className="min-h-screen bg-gg-black pt-24 pb-12">
        <div className="max-w-2xl mx-auto px-6 text-center">
          <AlertCircle size={48} className="text-yellow-500 mx-auto mb-4" />
          <h1 className="font-display text-2xl font-bold text-white mb-2">Access Denied</h1>
          <p className="text-gg-gray-400 mb-6">Only Management Firm administrators can access team management.</p>
          <Link href="/account" className="btn-primary">Back to Account</Link>
        </div>
      </div>
    )
  }

  // Server bill (always sent; figures may be null). Line-by-line view only
  // with a real total; invite-and-pay only when the server says the invite
  // can add the user (free open seat or a quoted charge). Else today's flow.
  const billView = showsBill(bill) ? bill : null
  const inviteAndPay = usesInviteAndPay(bill)
  const trialRunningNow = !!trialEnd && new Date(trialEnd) > new Date()
  const inviteCharge = inviteAndPay && quote
    ? quoteText(quote.q, { nextBillDate: billDate(bill?.nextBillDate, 'long'), trialRunning: trialRunningNow, cancelledTrialEnd: trialCancelled && trialRunningNow ? billDate(trialEnd, 'long') : null, trialCancelled })
    : null
  const removeNote = removalNote(bill, billDate, { trialing, trialCancelled })
  // Every user limit comes from the server (pricing.max_users; null = none).
  const cap = userCap(bill, maxTotalUsers)
  const capText = userCapText(bill, maxTotalUsers, (d) => billDate(d, 'long'))
  // Add Member dialog: the quote's own max_users when it sent one (null = no limit, say nothing).
  const dialogCapText = quote && quote.q.maxUsers !== undefined ? (quote.q.maxUsers == null ? null : (capText || `Up to ${quote.q.maxUsers} users total`)) : capText
  // "$9.99/mo until <renewal>, then $30.00/mo" (server figures), price-change window only.
  const addOfferText = addUserOfferText(bill?.addUserOffer ?? null, (d) => billDate(d, 'long'))
  const quoteOfferText = quote ? addUserOfferText(readAddUserOffer(quote.q.priceChange), (d) => billDate(d, 'long')) : null

  // Today's "+ Add users" (seats bought before inviting), used whenever the
  // invite cannot add the seat itself. No "contact us" (owner 12/1 ruling
  // 10): at an older server's user limit the page just says so.
  const legacyAddUsers = inviteAndPay ? null : (cap != null && maxSeats >= cap) ? (
    <span className="text-xs text-gg-gray-400">
      Your plan has the most users it can have ({cap}).
    </span>
  ) : (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={() => { setError(''); setSeatsToAdd(1); setShowSeatsModal(true) }}
        className="text-xs px-3 py-1.5 rounded-full transition font-medium btn-fill-pink"
      >
        + Add users ({addOfferText || `${seatPriceLabel} each`})
      </button>
      {capText && <span className="text-[11px] text-gg-gray-500">{capText}</span>}
    </div>
  )

  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-3xl mx-auto px-6">
        {/* Header. Wraps rather than pushing Add Member off the right edge
            of a phone, where it was unreachable. */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div className="flex min-w-0 items-center gap-4">
            <Link 
              href="/account" 
              aria-label="Back to account"
              className="w-10 h-10 bg-gg-gray-800 rounded-lg flex items-center justify-center text-gg-gray-400 hover:text-white hover:bg-gg-gray-700 transition-colors"
            >
              <ArrowLeft size={20} />
            </Link>
            <div>
              <h1 className="font-display text-3xl font-bold text-white">Team Management</h1>
              <p className="text-gg-gray-400">Manage your firm's team members</p>
            </div>
          </div>
          {!planEnded && <button
            onClick={() => {
              setError('')
              // Invite-and-pay: the invite itself adds the paid seat, after
              // the confirmation in the invite form. Otherwise (switch OFF,
              // older server, Stripe unreadable): seats are bought first.
              if (!inviteAndPay && teamMembers.length + 1 >= maxSeats) { setSeatsToAdd(1); setShowSeatsModal(true) } else { setShowInviteModal(true) }
            }}
            className="btn-primary flex shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <UserPlus size={18} />
            Add Member
          </button>}
        </div>

        {paymentProblem && <FirmPaymentBanner isAdmin />}
        {!planEnded && <FirmPayMethod />}
        {!planEnded && <FirmBackupPayMethod />}
        {seatNotices.map((n) => (
          <div key={n.id} className="mb-6 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3" data-testid="seat-payment-notice">
            <p className="text-sm text-red-300 flex-1 min-w-[12rem]">{n.message}</p>
            <button
              type="button"
              onClick={() => void dismissSeatNotice(n.id)}
              disabled={dismissingId === n.id}
              className="font-semibold py-2 px-4 rounded-lg text-sm disabled:opacity-50 btn-fill-gray"
            >
              Dismiss
            </button>
          </div>
        ))}

        {/* Success/Error Messages */}
        {success && (
          <div className="card bg-green-500/10 border-green-500/30 mb-6 flex items-center gap-3">
            <Check className="text-green-500" size={20} />
            <p className="text-green-400">{success}</p>
          </div>
        )}

        {error && (
          <div className="card bg-red-500/10 border-red-500/30 mb-6 flex items-center gap-3">
            <AlertCircle className="text-red-500" size={20} />
            <p className="text-red-400">{error}</p>
          </div>
        )}

        {planEndText && (
          <div className="card bg-yellow-500/10 border-yellow-500/30 mb-6" data-testid="plan-end">
            <h3 className="font-semibold text-white">Your plan is cancelled</h3>
            <p className="text-white text-sm mt-1">{planEndText}</p>
          </div>
        )}

        {/* Plan Info. With a newer server: the firm's bill exactly as Stripe
            has it (lines, total, cycle, next bill), CONTRACT §7. */}
        {planEnded ? (
          <div className="card mb-8" data-testid="plan-ended">
            <h3 className="font-semibold text-white">Your firm&apos;s plan has ended</h3>
            <p className="text-gg-gray-400 text-sm mt-1">
              Nothing is being charged. Renew it on the{' '}
              <Link href="/account/subscription" className="text-gg-pink hover:underline">Subscription page</Link>{' '}
              to bring your whole team back.
            </p>
          </div>
        ) : billView ? (
          <div className="card bg-gradient-to-r from-gg-pink/10 to-purple-500/10 border-gg-pink/30 mb-8">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-gg-pink/20 rounded-xl flex items-center justify-center shrink-0">
                  <Crown className="text-gg-pink" size={24} />
                </div>
                <div>
                  <h3 className="font-semibold text-white">Management Firm Plan</h3>
                  <p className="text-gg-gray-400 text-sm">
                    {teamCountText(billView)} · billed {billView.cycle === 'monthly' ? 'monthly' : 'annually'}
                  </p>
                </div>
              </div>
              {legacyAddUsers}
            </div>
            <div className="space-y-1.5 text-sm">
              {billAddsUp(billView) && billView.lines.map((line) => (
                <div key={line.label} className="flex justify-between gap-4">
                  <span className="text-gg-gray-400">{billLineText(line, cycleShort(billView.cycle))}</span>
                  <span className="text-white">{money(line.amount, { cents: true })}/{cycleShort(billView.cycle)}</span>
                </div>
              ))}
              {billSummaryRows(billView).map((row, i) => (
                <div
                  key={row.kind}
                  className={`flex justify-between gap-4 ${i === 0 ? 'pt-2 border-t border-gg-gray-700' : ''}`}
                >
                  <span className={row.kind === 'total' ? 'text-white font-semibold' : 'text-gg-gray-400'}>{row.label}</span>
                  <span className={row.kind === 'total' || row.kind === 'next' ? 'text-white font-semibold' : row.kind === 'discount' ? 'text-green-400' : 'text-white'}>
                    {row.amount}{row.kind === 'adjustment' || row.kind === 'next' ? '' : `/${cycleShort(billView.cycle)}`}
                  </span>
                </div>
              ))}
            </div>
            {billView.reducedBill && (
              // The lower bill from a later renewal, as its own dated block.
              <div className="mt-4 pt-3 border-t border-gg-gray-700 space-y-1.5 text-sm" data-testid="reduced-bill">
                <p className="text-white font-semibold">
                  From {billDate(billView.reducedBill.date) || 'a later renewal'}:
                </p>
                {billAddsUp(billView.reducedBill) && billView.reducedBill.lines.map((line) => (
                  <div key={line.label} className="flex justify-between gap-4">
                    <span className="text-gg-gray-400">{billLineText(line, cycleShort(billView.cycle))}</span>
                    <span className="text-white">{money(line.amount, { cents: true })}/{cycleShort(billView.cycle)}</span>
                  </div>
                ))}
                {billSummaryRows(billView.reducedBill).map((row) => (
                  <div key={row.kind} className="flex justify-between gap-4">
                    <span className={row.kind === 'total' ? 'text-white font-semibold' : 'text-gg-gray-400'}>{row.label}</span>
                    <span className={row.kind === 'total' ? 'text-white font-semibold' : row.kind === 'discount' ? 'text-green-400' : 'text-white'}>
                      {row.amount}/{cycleShort(billView.cycle)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {billView.priceChange && (
              // An old-plan firm's new price (owner 12/16): today's bill stays
              // above; the new one, from its date, as its own block.
              <div className="mt-4 pt-3 border-t border-gg-gray-700 space-y-1.5 text-sm" data-testid="price-change">
                <p className="text-white font-semibold">
                  From {billDate(billView.priceChange.date) || 'your next renewal'}: {money(billView.priceChange.total, { cents: true })}/{cycleShort(billView.cycle)}
                </p>
                {billAddsUp(billView.priceChange) && billView.priceChange.lines.map((line) => (
                  <div key={line.label} className="flex justify-between gap-4">
                    <span className="text-gg-gray-400">{billLineText(line, cycleShort(billView.cycle))}</span>
                    <span className="text-white">{money(line.amount, { cents: true })}/{cycleShort(billView.cycle)}</span>
                  </div>
                ))}
                {billAddsUp(billView.priceChange) && billView.priceChange.discount && billSummaryRows(billView.priceChange).map((row) => (
                  <div key={row.kind} className="flex justify-between gap-4">
                    <span className={row.kind === 'total' ? 'text-white font-semibold' : 'text-gg-gray-400'}>{row.label}</span>
                    <span className={row.kind === 'total' ? 'text-white font-semibold' : row.kind === 'discount' ? 'text-green-400' : 'text-white'}>
                      {row.amount}/{cycleShort(billView.cycle)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {nextBillText(billView, billDate) && (
              <p className="text-gg-gray-400 text-sm mt-3" data-testid="next-bill">
                <span className="text-white">{nextBillText(billView, billDate)}</span>
              </p>
            )}
            {!billView.priceChange && billView.legacyPricing && billView.newPriceFrom && billView.newPriceTotal != null && (
              <p className="text-gg-gray-400 text-sm mt-1">
                From <span className="text-white">{billDate(billView.newPriceFrom)}</span> your plan is priced per user:{' '}
                <span className="text-white">{money(billView.newPriceTotal, { cents: true })}/{cycleShort(billView.cycle)}</span> for your current users.
              </p>
            )}
          </div>
        ) : (
        <div className="card bg-gradient-to-r from-gg-pink/10 to-purple-500/10 border-gg-pink/30 mb-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-gg-pink/20 rounded-xl flex items-center justify-center">
                <Crown className="text-gg-pink" size={24} />
              </div>
              <div>
                <h3 className="font-semibold text-white">Management Firm Plan</h3>
                <p className="text-gg-gray-400 text-sm">
                  {teamMembers.length + 1} of {maxSeats} users • {Math.max(0, maxSeats - teamMembers.length - 1)} remaining
                </p>
              </div>
            </div>
            {legacyAddUsers}
          </div>
        </div>
        )}

        {/* Team Members List */}
        <div className="space-y-4">
          {/* Admin (current user) */}
          <div className="card">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-gradient-to-br from-gg-pink to-gg-pink-dark rounded-full flex items-center justify-center">
                  <span className="text-lg font-bold text-black">
                    {user?.first_name?.[0]}{user?.last_name?.[0]}
                  </span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-white">
                      {user?.first_name} {user?.last_name}
                    </h3>
                    <span className="text-xs bg-gg-pink/20 text-gg-pink px-2 py-0.5 rounded flex items-center gap-1">
                      <Shield size={10} />
                      Admin
                    </span>
                  </div>
                  <p className="text-sm text-gg-gray-400">{user?.email}</p>
                </div>
              </div>
              <span className="text-xs text-gg-gray-500">You</span>
            </div>
          </div>

          {/* Team Members */}
          {teamMembers.map((member) => (
            <div key={member.id} className="card">
              {/* Wraps on a narrow screen. On one line this row overflowed its
                  own card by ~150px on a phone once a member carried a status
                  chip and a Resend button — the button ran off the right edge
                  and could not be pressed. */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* basis-64, so the identity block never gets squeezed to
                    "a…" — when there is no room beside it the action group
                    wraps to its own line underneath instead. */}
                <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
                  <div className="w-12 h-12 shrink-0 bg-gg-gray-700 rounded-full flex items-center justify-center">
                    <span className="text-lg font-bold text-gg-gray-300">
                      {member.first_name?.[0]}{member.last_name?.[0]}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-white">
                        {member.first_name} {member.last_name}
                      </h3>
                      <span className="text-xs bg-gg-gray-700 text-gg-gray-400 px-2 py-0.5 rounded">
                        Member
                      </span>
                      {/* A seat that is paid for but never used is the thing
                          worth seeing on this page, so it is said plainly
                          rather than left for the admin to infer. */}
                      {memberStatusChip(member) && (
                        <span className="text-xs bg-gg-gold/15 text-gg-gold px-2 py-0.5 rounded">
                          {memberStatusChip(member)}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-sm text-gg-gray-400">{member.email}</p>
                    {resendResult[member.id] && (
                      <p className={`mt-1 text-xs ${
                        resendResult[member.id].ok ? 'text-green-400' : 'text-red-400'}`}>
                        {resendResult[member.id].text}
                      </p>
                    )}
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  {/* Send the invitation again. Only for a member who has
                      never signed in: an invite sets a password, so offering it
                      to someone who already has one would be misleading — they
                      need Forgot Password instead. Labelled rather than an
                      icon alone, because it is the one control on this row
                      whose effect is invisible from the page. */}
                  {member.has_signed_in === false && (
                    <button
                      onClick={() => handleResendInvite(member)}
                      disabled={resendingId === member.id}
                      title={`Send the invitation to ${member.email} again`}
                      className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-50 btn-fill-gray"
                    >
                      {resendingId === member.id
                        ? <Loader2 size={14} className="animate-spin" />
                        : <Mail size={14} />}
                      {resendingId === member.id ? 'Sending…' : 'Resend invite'}
                    </button>
                  )}
                  {/* Correct a mistyped address. Sits before Remove because
                      deleting and re-adding was the only way to fix a typo, and
                      that loses the seat's history. */}
                  <button
                    onClick={() => {
                      setMemberBeingEdited(member)
                      setEditEmail(member.email)
                      setEditError('')
                      setEditNote('')
                    }}
                    title="Change this member's email address"
                    aria-label={`Change the email address for ${member.first_name} ${member.last_name}`}
                    className="text-gg-gray-500 hover:text-gg-pink transition-colors p-2"
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    onClick={() => setMemberPendingRemoval(member)}
                    disabled={removingId === member.id}
                    title={`Remove ${member.first_name} ${member.last_name}`}
                    aria-label={`Remove ${member.first_name} ${member.last_name}`}
                    className="text-gg-gray-500 hover:text-red-400 transition-colors p-2"
                  >
                    {removingId === member.id ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <Trash2 size={18} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Empty State */}
          {teamMembers.length === 0 && (
            <div className="card text-center py-12">
              <Users size={48} className="text-gg-gray-600 mx-auto mb-4" />
              <h3 className="font-display text-xl font-semibold text-white mb-2">No Team Members Yet</h3>
              <p className="text-gg-gray-400 mb-6">Add team members to give them access to your firm's subscription.</p>
              <button
                onClick={() => setShowInviteModal(true)}
                className="btn-primary inline-flex items-center gap-2"
              >
                <UserPlus size={18} />
                Add Your First Member
              </button>
            </div>
          )}
        </div>

        {editNote && (
          <div className="card mb-4 flex items-center gap-2 text-sm text-green-400">
            <Check size={16} /> {editNote}
          </div>
        )}

        {/* Change a member's email */}
        {memberBeingEdited && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 rounded-xl border border-gg-gray-700 max-w-md w-full p-6">
              <DialogKeys onClose={() => setMemberBeingEdited(null)} />
              <h2 className="font-display text-xl font-semibold text-white mb-2">
                Change Email Address
              </h2>
              <p className="text-gg-gray-400 text-sm mb-6">
                For {memberBeingEdited.first_name} {memberBeingEdited.last_name}. If they
                have never signed in, we&apos;ll send a fresh invitation to the new address —
                the old link went somewhere they cannot read.
              </p>
              <form onSubmit={handleSaveEmail}>
                <label htmlFor="team-email" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                <input
                  id="team-email"
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full bg-white text-gg-gray-900 rounded-lg px-4 py-3 mb-2"
                  placeholder="name@company.com"
                />
                {editError && (
                  <p className="text-red-400 text-sm mb-2 flex items-center gap-2">
                    <AlertCircle size={15} /> {editError}
                  </p>
                )}
                <div className="flex gap-3 mt-4">
                  <button
                    type="button"
                    onClick={() => setMemberBeingEdited(null)}
                    disabled={savingEdit}
                    className="flex-1 btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit || !editEmail.trim() ||
                      editEmail.trim().toLowerCase() === memberBeingEdited.email.toLowerCase()}
                    className="flex-1 btn-primary flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {savingEdit ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                    Save
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Remove Member Confirmation */}
        {memberPendingRemoval && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 rounded-xl p-6 max-w-md w-full border border-gg-gray-700">
              <DialogKeys onClose={() => setMemberPendingRemoval(null)} />
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-red-500/20 rounded-full flex items-center justify-center">
                  <Trash2 className="text-red-500" size={20} />
                </div>
                <h3 className="text-xl font-semibold text-white">Remove Team Member</h3>
              </div>

              <p className="text-gg-gray-400 mb-6">
                Remove {memberPendingRemoval.first_name} {memberPendingRemoval.last_name} from your firm?
                They will immediately lose access to your firm&apos;s subscription.
              </p>
              {removeNote && (
                <p className="text-gg-gray-400 text-sm -mt-3 mb-6">{removeNote}</p>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => setMemberPendingRemoval(null)}
                  disabled={removingId === memberPendingRemoval.id}
                  className="flex-1 btn-solid-secondary"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleRemoveMember(memberPendingRemoval.id)}
                  disabled={removingId === memberPendingRemoval.id}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg px-4 py-3 flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                >
                  {removingId === memberPendingRemoval.id ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <Trash2 size={18} />
                  )}
                  Remove
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add seats modal (at the cap, or from the plan card) */}
        {showSeatsModal && (() => {
          // null = no limit: the stepper never stops at a number of its own.
          const remaining = cap == null ? null : Math.max(0, cap - maxSeats)
          const n = remaining == null ? seatsToAdd : Math.min(seatsToAdd, remaining)
          // During the free days the next bill IS the trial end: show the server's
          // one day for both, so this pop-up and the bill card always agree.
          const trialRunning = !!trialEnd && new Date(trialEnd) > new Date()
          const trialDate = trialRunning ? (billDate(bill?.nextBillDate, 'monthDay') || billDate(trialEnd, 'monthDay')) : null
          return (
            <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
              <div role="dialog" aria-modal="true" className="bg-gg-gray-900 rounded-xl border border-gg-gray-700 max-w-md w-full p-6">
                <DialogKeys onClose={() => setShowSeatsModal(false)} />
                <h2 className="font-display text-xl font-semibold text-white mb-2">Add users to your plan</h2>
                <p className="text-gg-gray-400 text-sm mb-4">
                  You are using {teamMembers.length + 1} of {maxSeats} users. Each additional user is {addOfferText || seatPriceLabel}.{capText ? ` ${capText}.` : ''}
                  {trialCancelled ? ` ${cancelledTrialUsersText(trialRunning ? billDate(trialEnd, 'long') : null)}` : trialDate ? ` Nothing is charged until your free days end on ${trialDate}; new users are then billed with your plan.` : ' New users are prorated for the rest of your current billing period.'}
                </p>
                <label className="block text-sm font-medium text-gg-gray-300 mb-2">How many users to add?</label>
                <div className="flex items-center gap-3 mb-6">
                  <button type="button" onClick={() => setSeatsToAdd(v => Math.max(1, v - 1))} className="w-10 h-10 rounded-lg text-lg btn-fill-gray">−</button>
                  <span className="text-white text-xl font-semibold w-8 text-center">{n}</span>
                  <button type="button" onClick={() => setSeatsToAdd(v => (remaining == null ? v + 1 : Math.min(remaining, v + 1)))} className="w-10 h-10 rounded-lg text-lg btn-fill-gray">+</button>
                  <span className="text-gg-gray-400 text-sm">→ {maxSeats + n} users total</span>
                </div>
                {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
                <div className="flex gap-4">
                  <button type="button" onClick={() => { setShowSeatsModal(false); setError('') }} className="btn-secondary flex-1">Cancel</button>
                  <button type="button" disabled={upgradingSeats || n < 1} onClick={() => handleUpgradeSeats(n)} className="btn-primary flex-1 flex items-center justify-center gap-2">
                    {upgradingSeats ? <Loader2 size={18} className="animate-spin" /> : null}
                    {upgradingSeats ? 'Adding…' : `Add ${n} user${n === 1 ? '' : 's'}`}
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Invite Modal */}
        {showInviteModal && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 rounded-xl border border-gg-gray-700 max-w-md w-full p-6">
              <DialogKeys onClose={() => setShowInviteModal(false)} />
              <h2 className="font-display text-xl font-semibold text-white mb-4">Add Team Member</h2>
              <p className="text-gg-gray-400 text-sm mb-6">
                Create an account for a new team member. They&apos;ll see everything your firm sees.
              </p>
              {inviteAndPay && quoteLoading && (
                <div className="mb-6 rounded-lg bg-gg-gray-800 p-3 text-sm flex items-center gap-2 text-gg-gray-300" data-testid="invite-charge-loading">
                  <Loader2 size={14} className="animate-spin" /> Checking the price…
                </div>
              )}
              {inviteAndPay && !quoteLoading && quoteError && (
                <div className="mb-6 rounded-lg bg-red-500/10 border border-red-500/30 p-3 text-sm">
                  <p className="text-red-300">{quoteError}</p>
                </div>
              )}
              {dialogCapText && !quoteLoading && (
                <p className="mb-3 text-xs text-gg-gray-400" data-testid="invite-cap">{dialogCapText}</p>
              )}
              {quoteOfferText && !quoteLoading && (
                <div className="mb-6 rounded-lg bg-gg-gray-800 p-3 text-sm" data-testid="invite-offer">
                  <p className="text-gg-gray-300">One more user: <span className="text-white font-semibold">{quoteOfferText}</span></p>
                </div>
              )}
              {inviteCharge && !quoteLoading && (
                <div className="mb-6 rounded-lg bg-gg-gray-800 p-3 text-sm" data-testid="invite-charge">
                  <p className="text-white font-semibold">{inviteCharge.headline}</p>
                  <p className="text-gg-gray-300 mt-1">{inviteCharge.detail}</p>
                  {quoteNotice && <p className="text-gg-pink mt-2">{quoteNotice}</p>}
                </div>
              )}

              <form onSubmit={handleInvite} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="team-first-name" className="block text-sm font-medium text-gg-gray-300 mb-2">First Name</label>
                    <input
                      id="team-first-name"
                      type="text"
                      value={inviteForm.firstName}
                      onChange={(e) => setInviteForm({ ...inviteForm, firstName: e.target.value })}
                      className="w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="John"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="team-last-name" className="block text-sm font-medium text-gg-gray-300 mb-2">Last Name</label>
                    <input
                      id="team-last-name"
                      type="text"
                      value={inviteForm.lastName}
                      onChange={(e) => setInviteForm({ ...inviteForm, lastName: e.target.value })}
                      className="w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      placeholder="Doe"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="team-email-2" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                  <input
                    id="team-email-2"
                    type="email"
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                    className="w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                    placeholder="john@example.com"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="team-cell-phone" className="block text-sm font-medium text-gg-gray-300 mb-2">Cell Phone</label>
                  <input
                    id="team-cell-phone"
                    type="tel"
                    value={inviteForm.phone}
                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                    className="w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                    placeholder="(555) 123-4567"
                    required
                  />
                </div>

                <p className="text-xs text-gg-gray-500">
                  We&apos;ll email them an invitation to set up their own password.
                </p>

                {error && (
                  <p className="text-red-400 text-sm">{error}</p>
                )}

                <div className="flex gap-4 mt-6">
                  <button
                    type="button"
                    onClick={() => {
                      setShowInviteModal(false)
                      setError('')
                    }}
                    className="btn-solid-secondary flex-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={inviting || (inviteAndPay && (quoteLoading || !inviteCharge?.canAdd))}
                    className="btn-primary flex-1 flex items-center justify-center gap-2"
                  >
                    {inviting ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        Adding...
                      </>
                    ) : (
                      <>
                        <UserPlus size={18} />
                        {inviteCharge?.pays ? 'Add and pay now' : 'Add Member'}
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
