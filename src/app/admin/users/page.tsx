'use client'

import { useState, useEffect, useRef } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { websiteHref, websiteLabel, firmWebsiteProblem, firmPhoneProblem, phoneLabel } from '@/lib/firmWebsite'
import FirmLogo from '@/components/admin/FirmLogo'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowUp, ArrowDown, Search, UserCheck, UserX, Shield, Loader2, ChevronDown, Edit2, X, Check, DollarSign, RefreshCw, QrCode } from 'lucide-react'
import { billDate, BUSINESS_TIME_ZONE } from '@/lib/billDate'
import { rowPrice } from '@/lib/billedPrice'
import { freeAccountMarker, stillBilledIndex, stillBilledMarker } from '@/lib/freeAccount'
import FreeAccountControl from '@/components/admin/FreeAccountControl'
import { usePlanSwitch } from '@/hooks/usePlanSwitch'
import {
  PLAN_FILTERS, QUICK_PICKS, userListQuery, quickPickRange, activeQuickPick, nextPaymentCell, summaryLine,
  type PlanFilter, type PlanGroup, type NextPayment, type ListSummary,
} from '@/lib/manageUsersFilters'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

// Admin access override (2026-08-18): grant a user MORE access than they pay
// for. Never changes billing — no Stripe/Apple call, user_subscriptions is
// not written. Empty value = no override (falls back to their real plan).
const OVERRIDE_OPTIONS = [
  { value: '', label: 'No override' },
  { value: 'premium_state', label: 'Premium (their states)' },
  { value: 'firm_user', label: 'Firm user (all states)' },
  { value: 'firm_admin', label: 'Firm admin (all states)' },
]
const FIRM_OVERRIDES = ['firm_user', 'firm_admin']

const ACCOUNT_TYPES = [
  { value: 'individual', label: 'Individual' },
  { value: 'firm_admin', label: 'Firm Admin' },
  { value: 'firm_user', label: 'Firm User' },
  { value: 'groundgoat_sales', label: 'GG Sales' },
  { value: 'groundgoat_admin', label: 'GG Admin' },
]

interface Subscription {
  subscription_type: string | null
  county: string | null
  state: string
  status: string
  monthly_price: number | null
  /** What the row bills after its coupon (shown first); monthly_price = list. */
  billed_price?: number | null
  list_price?: number | null
  billing_cycle: string
  current_period_end: string | null
  payment_method: string | null
  promo_code: string | null
}

interface Payment {
  source: 'stripe' | 'apple'
  id: string
  number?: string | null
  status: string | null
  amount_due?: number
  amount_paid?: number | null
  currency: string
  created: string | null
  period_start?: string | null
  period_end?: string | null
  hosted_invoice_url?: string | null
  invoice_pdf?: string | null
  description?: string | null
  subscription_type?: string
  state?: string | null
  county?: string | null
  billing_cycle?: string
}

interface PaymentHistory {
  payments: Payment[]
  stripe_error?: string | null
}

interface User {
  id: string
  email: string
  first_name: string
  last_name: string
  phone: string | null
  account_type: string
  // Admin access override (2026-08-18). access_override is what was granted;
  // access_override_active is false once an expiry has passed — an expired
  // override behaves like none, so the row must distinguish them.
  access_override?: string | null
  access_override_active?: boolean
  access_override_firm_id?: string | null
  access_override_reason?: string | null
  access_override_expires_at?: string | null
  // Free account (owner 12/17): Basic / Premium, every state, never billed.
  free_account?: string | null
  free_account_active?: boolean
  free_account_reason?: string | null
  free_account_expires_at?: string | null
  still_billed?: string[]
  still_billed_platforms?: string[]
  is_active: boolean
  is_verified: boolean
  created_at: string
  subscription_count: number
  total_monthly: number
  subscription_status: string | null
  subscriptions: Subscription[]
  sales_rep_id: string | null
  sales_rep?: { id: string; first_name: string; last_name: string; email: string } | null
  referred_by?: { id: string; first_name: string; last_name: string; email: string } | null
  payment_source: string | null
  // Owner 12/13: company name + website for firm admins and members.
  management_firm_id?: string | null
  firm_name?: string | null
  firm_website?: string | null
  firm_phone?: string | null
  firm_has_logo?: boolean
  firm_logo_v?: number | null
  // Owner 12/13: only Ground Goat admins, sales and the people he named
  // have a referral QR code; the server refuses the download for anyone else.
  has_qr?: boolean
  // Plan group + next payment (owner 12/21), decided on the server
  // (admin_user_plan.py) — the Plan filter, the Next payment column, its
  // date filter and the total line all read these.
  plan_group?: PlanGroup
  plan_group_label?: string
  plan_group_free?: boolean
  next_payment?: NextPayment
  // null when no activity was ever recorded. Collection began 2026-06-07, so
  // for anyone who went quiet before that null means "not measured", NOT
  // "never used it" — rendered as "—" rather than "0" so reading the screen
  // can't confuse the two.
  usage?: {
    last_active_at: string | null
    active_days_30: number
    active_days_7: number
    requests_30: number
    requests_7: number
  } | null
}

// Sorting — owner's exact five: first name A-Z, last name A-Z, highest
// usage, most recent usage, date signed up. Each getter returns null for
// "no data" so compareUsers() can push those rows to the end regardless of
// direction, instead of interleaving them or (for dates) sorting them as
// epoch-0 "oldest ever" entries.
// 'next_payment' (owner 12/21) is sorted on the server, like the filters.
type SortField = 'first_name' | 'last_name' | 'usage' | 'last_active' | 'signup' | 'next_payment'
type SortDir = 'asc' | 'desc'

const SORT_FIELD_GETTERS: Record<SortField, (u: User) => number | string | null> = {
  // Case-insensitive, whitespace-trimmed; empty/missing name -> null (sorts last).
  first_name: (u) => {
    const v = (u.first_name || '').trim().toLowerCase()
    return v || null
  },
  // Uses the last_name column directly, so single-word names (empty
  // last_name) just fall out as "missing" -> sort last, never throw.
  last_name: (u) => {
    const v = (u.last_name || '').trim().toLowerCase()
    return v || null
  },
  // "Highest usage" = requests in the last 30 days, the same figure shown
  // in the Activity (30d) column. usage === null means never measured
  // (collection began 2026-06-07) -> null, not 0, so it sorts last rather
  // than tying with genuinely-idle-but-measured users.
  usage: (u) => (u.usage ? u.usage.requests_30 : null),
  last_active: (u) => {
    if (!u.usage?.last_active_at) return null
    const t = new Date(u.usage.last_active_at).getTime()
    return Number.isNaN(t) ? null : t
  },
  signup: (u) => {
    if (!u.created_at) return null
    const t = new Date(u.created_at).getTime()
    return Number.isNaN(t) ? null : t
  },
  // Not used to sort here (the server sorts this one); kept for the type.
  next_payment: (u) => u.next_payment?.date ?? null,
}

// Default direction per field = what the owner would obviously expect:
// names A-Z, usage highest-first, most-recent-usage newest-first,
// signed-up newest-first (matches the backend's default created_at DESC).
const SORT_FIELD_DEFAULT_DIR: Record<SortField, SortDir> = {
  first_name: 'asc',
  last_name: 'asc',
  usage: 'desc',
  last_active: 'desc',
  signup: 'desc',
  next_payment: 'asc',
}

const SORT_FIELD_LABELS: Record<SortField, { asc: string; desc: string }> = {
  first_name: { asc: 'First name (A-Z)', desc: 'First name (Z-A)' },
  last_name: { asc: 'Last name (A-Z)', desc: 'Last name (Z-A)' },
  usage: { desc: 'Highest usage', asc: 'Lowest usage' },
  last_active: { desc: 'Most recent usage', asc: 'Least recent usage' },
  signup: { desc: 'Date signed up (newest)', asc: 'Date signed up (oldest)' },
  next_payment: { asc: 'Next payment (soonest)', desc: 'Next payment (latest)' },
}

// Order here drives the dropdown's item order, so it matches the order the
// owner listed the five sorts in.
const SORT_FIELDS: SortField[] = ['first_name', 'last_name', 'usage', 'last_active', 'signup', 'next_payment']

function compareUsers(a: User, b: User, field: SortField, dir: SortDir): number {
  const va = SORT_FIELD_GETTERS[field](a)
  const vb = SORT_FIELD_GETTERS[field](b)
  const aMissing = va === null || va === undefined
  const bMissing = vb === null || vb === undefined
  if (aMissing && bMissing) return 0
  if (aMissing) return 1 // missing always sinks to the end, regardless of direction
  if (bMissing) return -1
  const cmp =
    typeof va === 'string' && typeof vb === 'string'
      ? va.localeCompare(vb, undefined, { sensitivity: 'base' })
      : (va as number) - (vb as number)
  return dir === 'asc' ? cmp : -cmp
}

export default function AdminUsersPage() {
  // Nationwide switch ON (owner 12/17): a Basic/Premium plan covers every
  // state, so its row's state is only the home state the checkout carried.
  const planSwitch = usePlanSwitch()
  const router = useRouter()
  const [currentUser, setCurrentUser] = useState<any>(null)
  const [users, setUsers] = useState<User[]>([])
  const [salesReps, setSalesReps] = useState<User[]>([])
  // Management firms, for the access-override firm picker.
  const [firms, setFirms] = useState<{ id: string; name: string; subscription_status: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterType, setFilterType] = useState('all')
  const [showFilterDropdown, setShowFilterDropdown] = useState(false)
  // null = no sort applied yet -> table stays in whatever order fetchUsers()
  // delivered (backend's created_at DESC), matching the page's current
  // behavior until the owner actually picks a sort.
  const [sortField, setSortField] = useState<SortField | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [showSortDropdown, setShowSortDropdown] = useState(false)
  // Plan + Next payment filters (owner 12/21). Search, Type, Plan, the dates
  // and "Past due only" all go to the server together, so the list, the
  // counts on each Plan choice and the total line are right for everyone.
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all')
  const [showPlanDropdown, setShowPlanDropdown] = useState(false)
  const [npFrom, setNpFrom] = useState('')
  const [npTo, setNpTo] = useState('')
  const [pastDueOnly, setPastDueOnly] = useState(false)
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [listMeta, setListMeta] = useState<{
    all_users_count: number
    plan_counts: Record<PlanGroup, number> | null
    summary: ListSummary | null
  }>({ all_users_count: 0, plan_counts: null, summary: null })
  const [refreshing, setRefreshing] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const firstLoadDone = useRef(false)
  const requestSeq = useRef(0)
  const [editingUser, setEditingUser] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<{
    account_type: string
    is_active: boolean
    sales_rep_id: string | null
    // Access override (2026-08-18) — edited inline alongside account type,
    // but saved through its own admin-only, audited endpoint.
    access_override: string
    access_override_firm_id: string
    access_override_reason: string
  }>({
    account_type: '',
    is_active: true,
    sales_rep_id: null,
    access_override: '',
    access_override_firm_id: '',
    access_override_reason: '',
  })
  // Firm website, edited on a firm admin/member row and saved on the firm
  // (owner 12/13). Kept out of editForm so it never rides the user PATCH.
  const [firmWebsiteEdit, setFirmWebsiteEdit] = useState('')
  const [firmPhoneEdit, setFirmPhoneEdit] = useState('')
  const [saving, setSaving] = useState(false)
  const [expandedUser, setExpandedUser] = useState<string | null>(null)
  const [paymentHistory, setPaymentHistory] = useState<Record<string, PaymentHistory>>({})
  const [loadingPayments, setLoadingPayments] = useState<string | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('auth_token')
    if (!token) {
      router.push('/signin')
      return
    }
    checkAuth(token)
  }, [router])

  const checkAuth = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })

      if (!response.ok) throw new Error('Not authenticated')

      const userData = await response.json()
      setCurrentUser(userData)
      
      if (userData.account_type !== 'groundgoat_admin') {
        router.push('/account')
        return
      }

      fetchUsers(token, '')
    } catch (err) {
      router.push('/signin')
    }
  }

  const currentQuery = () => userListQuery({
    search: debouncedSearch,
    accountType: filterType,
    plan: planFilter,
    from: npFrom,
    to: npTo,
    pastDueOnly,
    sortByNextPayment: sortField === 'next_payment',
    sortDir,
  })

  const fetchUsers = async (token: string, query: string = currentQuery()) => {
    const seq = ++requestSeq.current
    setRefreshing(true)
    try {
      // No limit param — the endpoint used to default+cap at 200, which
      // would silently drop every user past that ceiling with no error and
      // no visual sign. The owner is about to cross 200 users; omitting
      // `limit` now returns everyone (project rule: NO PAGINATION EVER).
      // The filters ride along as query parameters (owner 12/21).
      const response = await fetch(`${API_URL}/api/admin/users${query}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      // A newer request (the owner changed a filter again) wins.
      if (seq !== requestSeq.current) return

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        setListError(typeof err.detail === 'string' ? err.detail : 'The user list could not be loaded. Please try again.')
      }
      if (response.ok) {
        setListError(null)
        const data = await response.json()
        const allUsers = data.users || data || []
        setUsers(allUsers)
        setListMeta({
          all_users_count: data.all_users_count ?? allUsers.length,
          plan_counts: data.plan_counts ?? null,
          summary: data.summary ?? null,
        })

        // Free accounts with a paid plan still renewing (owner 12/17): the
        // users list does not carry it, GET /api/admin/free-accounts does.
        if (allUsers.some((u: User) => u.free_account)) {
          fetch(`${API_URL}/api/admin/free-accounts`, { headers: { 'Authorization': `Bearer ${token}` } })
            .then(r => (r.ok ? r.json() : null))
            .then(fa => {
              const idx = stillBilledIndex(fa)
              if (Object.keys(idx).length === 0) return
              setUsers(prev => prev.map(u => (idx[u.id] ? { ...u, ...idx[u.id] } : u)))
            })
            .catch(() => {})
        }
        
        // Filter sales reps (GG Sales and GG Admin) and sort by first name.
        // Only from the unfiltered list: a filtered list would drop reps
        // from the edit dropdown.
        if (!query) {
        const reps = allUsers
          .filter((u: User) => 
            u.account_type === 'groundgoat_sales' || u.account_type === 'groundgoat_admin'
          )
          .sort((a: User, b: User) => 
            (a.first_name || '').localeCompare(b.first_name || '')
          )
        setSalesReps(reps)
        }
      }

      // Management firms for the access-override picker. Best-effort: the
      // page must still work if this fails — only the firm dropdown depends
      // on it, and a premium override needs no firm at all.
      if (!firstLoadDone.current) try {
        const firmRes = await fetchWithAuth(`${API_URL}/api/admin/management-firms`)
        if (firmRes.ok) {
          const firmData = await firmRes.json()
          setFirms(firmData.firms || [])
        }
      } catch {
        /* leave firms empty */
      }
    } catch (err) {
      console.error('Failed to fetch users:', err)
      if (seq === requestSeq.current) setListError('The user list could not be loaded. Please try again.')
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false)
        setRefreshing(false)
        firstLoadDone.current = true
      }
    }
  }

  // Search waits for a short pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 300)
    return () => clearTimeout(t)
  }, [searchTerm])

  // Any filter or the next-payment sort changed: ask the server again.
  const serverSortKey = sortField === 'next_payment' ? `np:${sortDir}` : ''
  useEffect(() => {
    if (!firstLoadDone.current) return
    const token = localStorage.getItem('auth_token')
    if (token) fetchUsers(token)
  }, [debouncedSearch, filterType, planFilter, npFrom, npTo, pastDueOnly, serverSortKey])

  const applyQuickPick = (pick: Parameters<typeof quickPickRange>[0]) => {
    const [a, b] = quickPickRange(pick, new Date(), BUSINESS_TIME_ZONE)
    setNpFrom(a)
    setNpTo(b)
  }
  const quickPickOn = activeQuickPick(npFrom, npTo, new Date(), BUSINESS_TIME_ZONE)

  // Owner 12/7: print-size referral QR (Goat badge in the centre) for
  // business cards. The API builds it; this only saves the file.
  const [qrBusy, setQrBusy] = useState<string | null>(null)
  const downloadQr = async (user: User) => {
    if (qrBusy) return
    setQrBusy(user.id)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/admin/users/${user.id}/referral-qr?size=2400`)
      if (!res.ok) throw new Error(String(res.status))
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `Ground_Goat_QR_${`${user.first_name || ''}_${user.last_name || ''}`.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'User'}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      alert('That QR code could not be downloaded. Please try again.')
    } finally {
      setQrBusy(null)
    }
  }

  const handleEdit = (user: User) => {
    setEditingUser(user.id)
    setEditForm({
      account_type: user.account_type,
      is_active: user.is_active,
      sales_rep_id: user.sales_rep_id,
      access_override: user.access_override || '',
      access_override_firm_id: user.access_override_firm_id || '',
      access_override_reason: user.access_override_reason || '',
    })
    setFirmWebsiteEdit(user.firm_website ? websiteLabel(user.firm_website) : '')
    setFirmPhoneEdit(user.firm_phone ? phoneLabel(user.firm_phone) : '')
  }

  const handleSave = async (userId: string) => {
    setSaving(true)
    const token = localStorage.getItem('auth_token')

    try {
      const response = await fetch(`${API_URL}/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editForm),
      })

      // Access override (2026-08-18) is a SEPARATE endpoint from the user
      // PATCH on purpose: it is admin-only, audited, and must never ride
      // along with ordinary profile edits. Empty selection = remove.
      const prevOverride = users.find(u => u.id === userId)?.access_override || ''
      const nextOverride = editForm.access_override || ''
      if (nextOverride !== prevOverride
          || (nextOverride && editForm.access_override_firm_id !== (users.find(u => u.id === userId)?.access_override_firm_id || ''))) {
        if (nextOverride) {
          const ovRes = await fetchWithAuth(`${API_URL}/api/admin/users/${userId}/access-override`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              override: nextOverride,
              firm_id: FIRM_OVERRIDES.includes(nextOverride) ? editForm.access_override_firm_id : undefined,
              reason: (editForm.access_override_reason || '').trim()
                || 'Granted from Manage Users',
            }),
          })
          if (!ovRes.ok) {
            const err = await ovRes.json().catch(() => ({}))
            alert(`Override not saved: ${err.detail || ovRes.status}`)
            setSaving(false)
            return
          }
        } else {
          await fetchWithAuth(`${API_URL}/api/admin/users/${userId}/access-override`, {
            method: 'DELETE',
          })
        }
      }

      // Firm website (owner 12/13): saved on the firm, so every person in
      // that firm shows the new website.
      const editedUser = users.find(u => u.id === userId)
      // Owner 12/13: website + phone required; only what changed is sent,
      // and the server never saves a blank.
      if (editedUser?.management_firm_id) {
        const contact: { website?: string; phone?: string } = {}
        if (firmWebsiteEdit.trim() !== websiteLabel(editedUser.firm_website || '')) contact.website = firmWebsiteEdit.trim()
        if (firmPhoneEdit.trim() !== phoneLabel(editedUser.firm_phone || '')) contact.phone = firmPhoneEdit.trim()
        if (Object.keys(contact).length) {
          const problem = ('website' in contact && firmWebsiteProblem(contact.website))
            || ('phone' in contact && firmPhoneProblem(contact.phone))
          if (problem) {
            alert(problem)
            setSaving(false)
            return
          }
          const wRes = await fetchWithAuth(`${API_URL}/api/admin/management-firms/${editedUser.management_firm_id}/contact`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(contact),
          })
          const wData = await wRes.json().catch(() => ({}))
          if (!wRes.ok) {
            alert(`Not saved: ${wData.detail || wRes.status}`)
            setSaving(false)
            return
          }
          setUsers(prev => prev.map(u => u.management_firm_id === editedUser.management_firm_id
            ? { ...u, firm_website: wData.website ?? null, firm_phone: wData.phone ?? null } : u))
        }
      }

      if (response.ok) {
        // Update local state
        const assignedRep = salesReps.find(r => r.id === editForm.sales_rep_id)
        setUsers(prev => prev.map(u => 
          u.id === userId 
            ? { 
                ...u, 
                account_type: editForm.account_type, 
                is_active: editForm.is_active,
                sales_rep_id: editForm.sales_rep_id,
                access_override: editForm.access_override || null,
                access_override_active: Boolean(editForm.access_override),
                access_override_firm_id: editForm.access_override_firm_id || null,
                access_override_reason: editForm.access_override_reason || null,
                sales_rep: assignedRep ? { 
                  id: assignedRep.id, 
                  first_name: assignedRep.first_name, 
                  last_name: assignedRep.last_name,
                  email: assignedRep.email 
                } : null
              }
            : u
        ))
        setEditingUser(null)
      }
    } catch (err) {
      console.error('Failed to update user:', err)
    } finally {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    setEditingUser(null)
  }

  const toggleExpand = (userId: string) => {
    const next = expandedUser === userId ? null : userId
    setExpandedUser(next)
    if (next && !paymentHistory[next]) {
      fetchPaymentHistory(next)
    }
  }

  const fetchPaymentHistory = async (userId: string) => {
    setLoadingPayments(userId)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/admin/users/${userId}/payment-history`)
      if (res.ok) {
        const data = await res.json()
        setPaymentHistory(prev => ({ ...prev, [userId]: { payments: data.payments || [], stripe_error: data.stripe_error } }))
      }
    } catch {
      // leave history unset; the row will show an empty state
    } finally {
      setLoadingPayments(null)
    }
  }

  // Search, Type, Plan and the Next payment dates are applied by the server
  // (owner 12/21), so `users` is already the filtered list.
  const filteredUsers = users

  // Sorts the already-filtered set, so search + filters + sort all
  // compose: changing one never resets another (each is its own state).
  // "Next payment" is sorted by the server and kept in its order.
  const sortedUsers = sortField && sortField !== 'next_payment'
    ? [...filteredUsers].sort((a, b) => compareUsers(a, b, sortField, sortDir))
    : filteredUsers

  const getAccountTypeBadge = (type: string) => {
    const badges: Record<string, { label: string, class: string }> = {
      'groundgoat_admin': { label: 'GG Admin', class: 'bg-red-500/20 text-red-400' },
      'groundgoat_sales': { label: 'GG Sales', class: 'bg-orange-500/20 text-orange-400' },
      'firm_admin': { label: 'Firm Admin', class: 'bg-purple-500/20 text-purple-400' },
      'firm_user': { label: 'Firm User', class: 'bg-blue-500/20 text-blue-400' },
      'individual': { label: 'Individual', class: 'bg-gray-500/20 text-gray-400' },
    }
    const badge = badges[type] || { label: type, class: 'bg-gray-500/20 text-gray-400' }
    return <span className={`px-2 py-1 rounded-full text-xs font-medium ${badge.class}`}>{badge.label}</span>
  }

  const getSubscriptionStatusBadge = (status: string | null, count: number) => {
    if (count === 0) {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-500/20 text-gray-400">No Sub</span>
    }
    if (status === 'active') {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-500/20 text-green-400">Active</span>
    }
    if (status === 'trialing') {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-400">trialing</span>
    }
    if (status === 'cancelled') {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-400">Cancelled</span>
    }
    return <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-500/20 text-gray-400">{status || 'Unknown'}</span>
  }

  const getPaymentSourceBadge = (source: string | null) => {
    if (source === 'stripe') {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-purple-500/20 text-purple-400">Stripe</span>
    }
    if (source === 'apple') {
      return <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-500/20 text-gray-300">Apple</span>
    }
    return <span className="text-gray-600">–</span>
  }

  // Human-readable plan names — kept in sync with how the app already names
  // these tiers elsewhere (mobile IAP config's "Basic"/"Premium",
  // the website account page's getPlanLabel, and pricing.ts's "Management
  // Firm"), not invented here.
  const getPlanLabel = (type: string | null | undefined) => {
    switch (type) {
      case 'basic_state': return 'Basic'
      case 'premium_state': return 'Premium'
      case 'county': return 'County'
      case 'state': return 'State'
      case 'firm': return 'Management Firm'
      default: return type || null
    }
  }

  // Plan + scope in one cell (owner: keep the table scannable rather than
  // adding more wide columns). Reads subscriptions[0] — the same primary
  // row the Sub/Billing/Price columns already read, deterministically
  // ordered by the backend's _subscription_display_order.
  //
  // firm_user members carry no subscription row of their own — the firm
  // admin holds the Stripe subscription, per management_firm_id — so a
  // firm_user with an empty subscriptions array is labeled from
  // account_type instead of falling through to a bare "–", which would
  // read as "no plan" when they actually have full firm-granted access.
  const getPlanCell = (user: User) => {
    const plan = getPaidPlanCell(user)
    const free = freeAccountMarker(user)
    const billed = stillBilledMarker(user)
    if (!free) return plan
    // A free account shows once, here (owner 12/17): under any paid plan, or
    // on its own when there is none.
    return (
      <div>
        {plan}
        <p
          className={`text-[10px] font-semibold ${user.free_account_active === false ? 'text-yellow-500' : 'text-green-400'}`}
          title={user.free_account_reason || ''}
          data-testid={`free-account-marker-${user.id}`}
        >
          {free}
        </p>
        {billed && (
          <span
            className="inline-block mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ backgroundColor: '#F59E0B', color: '#111' }}
            title={(user.still_billed || []).join(' ')}
            data-testid={`free-account-still-billed-${user.id}`}
          >
            {billed}
          </span>
        )}
      </div>
    )
  }

  const getPaidPlanCell = (user: User) => {
    const sub = user.subscriptions[0]
    const group = user.plan_group
    // The plan named here is the server's plan group (owner 12/21) — the
    // same one the Plan filter uses, so the column and the filter can never
    // disagree. Staff and firm members are named even with no row.
    if (group === 'staff') {
      return <span className="text-white text-xs">Ground Goat Staff</span>
    }
    if (group === 'firm' && !sub) {
      return <span className="text-white text-xs">Management Firm</span>
    }
    if (group === 'none' && sub) {
      // An ended plan: still named, but plainly ended.
      return (
        <div>
          <span className="text-gg-gray-400 text-xs">None</span>
          <div className="text-gg-gray-500 text-[10px]">Was {getPlanLabel(sub.subscription_type)}</div>
        </div>
      )
    }
    if (sub) {
      const label = group && group !== 'none' ? (user.plan_group_label || getPlanLabel(sub.subscription_type)) : getPlanLabel(sub.subscription_type)
      // Add a State (11/11) gives one row per state, so list every state on
      // a live row of this plan — not just the first one.
      const live = user.subscriptions.filter(s =>
        s.subscription_type === sub.subscription_type &&
        ['active', 'trialing', 'past_due'].includes(String(s.status || '')))
      const rows = live.length > 0 ? live : [sub]
      const scope = sub.subscription_type === 'firm' || group === 'firm'
        ? null
        : planSwitch.nationwide && (sub.subscription_type === 'basic_state' || sub.subscription_type === 'premium_state')
        ? 'Every state'
        : Array.from(new Set(rows.map(s => (s.county ? `${s.county} County, ${s.state}` : s.state)).filter(Boolean))).join(', ')
      return (
        <div>
          <span className="text-white text-xs">{label}</span>
          {scope && <div className="text-gg-gray-500 text-[10px]">{scope}</div>}
        </div>
      )
    }
    if (freeAccountMarker(user)) return null
    // A firm member whose firm stopped paying is no longer on a plan (this
    // used to read "Firm (managed)" for them too).
    return <span className="text-gg-gray-500 text-xs">None</span>
  }

  // Signup source badge next to the Sub cell. Reuses subscriptions[0]'s
  // payment_method, which the backend derives from concrete evidence on
  // the row (stripe_subscription_id / apple_original_transaction_id)
  // rather than users.payment_source, since the two can disagree (an
  // account created one way can carry a subscription paid the other way).
  // A firm_user shows a plain label instead of guessing Stripe/Apple —
  // they don't hold the billing relationship, their firm admin does.
  const getSourceCell = (user: User) => {
    const sub = user.subscriptions[0]
    if (sub) return getPaymentSourceBadge(sub.payment_method)
    if (user.account_type === 'firm_user') {
      return <span className="text-gg-gray-600 text-[10px]" title="Billed via the firm admin's subscription">Firm-managed</span>
    }
    return <span className="text-gray-600">–</span>
  }

  // Renewal / sign-up days: the site's one date helper (US Central).
  const formatDate = (dateString: string) => billDate(dateString, 'short') || '—'

  // "3d ago" reads faster than a date when scanning for who's gone quiet.
  const timeAgo = (iso: string | null | undefined) => {
    if (!iso) return null
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return null
    const mins = Math.floor((Date.now() - then) / 60000)
    if (mins < 60) return mins <= 1 ? 'just now' : `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    const days = Math.floor(hrs / 24)
    if (days < 30) return `${days}d ago`
    const months = Math.floor(days / 30)
    return months < 12 ? `${months}mo ago` : `${Math.floor(months / 12)}y ago`
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
  }

  // Check if current user can edit (only jmurphy@groundgoat.com)
  const canEdit = currentUser?.email === 'jmurphy@groundgoat.com'

  if (loading) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 className="animate-spin text-gg-pink" size={32} />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-7xl mx-auto px-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 mb-8 flex-wrap">
          <div className="flex items-center gap-4">
            <Link href="/admin/dashboard" className="text-gg-gray-400 hover:text-white">
              <ArrowLeft size={24} />
            </Link>
            <div>
              <h1 className="font-display text-4xl font-bold text-white">Manage Users</h1>
              <p className="text-gg-gray-400">{(listMeta.all_users_count || users.length).toLocaleString('en-US')} total users</p>
            </div>
          </div>
          {/* Force-refresh subscription prices from Stripe. Use this before
              running commission reports or doing bookkeeping reconciliation
              so the displayed amounts reflect the actual Stripe-billed
              prices (incl. promo discounts + annual-plan discounts).
              Apple IAP subs already show the price captured at signup
              from the Apple webhook — those don't need refreshing
              because Apple subscription prices don't change without the
              user re-accepting. */}
          <RefreshStripePricesButton onDone={() => {
            const t = localStorage.getItem('auth_token')
            if (t) fetchUsers(t)
          }} />
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gg-gray-500" size={20} />
            <input
              type="text"
              placeholder="Search users..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg pl-10 pr-4 py-3 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
            />
          </div>
          <div className="relative">
            <button
              onClick={() => setShowFilterDropdown(!showFilterDropdown)}
              className="flex items-center gap-2 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white"
            >
              <span>Type: {filterType === 'all' ? 'All Types' : ACCOUNT_TYPES.find(t => t.value === filterType)?.label || filterType}</span>
              <ChevronDown size={16} />
            </button>
            {showFilterDropdown && (
              <div className="absolute right-0 top-full mt-1 bg-gg-gray-800 border border-gg-gray-700 rounded-lg shadow-xl z-10 min-w-[150px]">
                <button
                  onClick={() => { setFilterType('all'); setShowFilterDropdown(false) }}
                  className="block w-full px-4 py-2 text-left text-gg-gray-300 hover:bg-gg-gray-700 hover:text-white"
                >
                  All Types
                </button>
                {ACCOUNT_TYPES.map(type => (
                  <button
                    key={type.value}
                    onClick={() => { setFilterType(type.value); setShowFilterDropdown(false) }}
                    className="block w-full px-4 py-2 text-left text-gg-gray-300 hover:bg-gg-gray-700 hover:text-white"
                  >
                    {type.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="relative">
            <button
              onClick={() => setShowPlanDropdown(!showPlanDropdown)}
              className="flex items-center gap-2 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white"
              data-testid="plan-filter"
            >
              <span>Plan: {PLAN_FILTERS.find(p => p.value === planFilter)?.label}</span>
              <ChevronDown size={16} />
            </button>
            {showPlanDropdown && (
              <div className="absolute right-0 top-full mt-1 bg-gg-gray-800 border border-gg-gray-700 rounded-lg shadow-xl z-10 min-w-[220px]">
                {PLAN_FILTERS.map(p => (
                  <button
                    key={p.value}
                    onClick={() => { setPlanFilter(p.value); setShowPlanDropdown(false) }}
                    className={`flex w-full justify-between gap-4 px-4 py-2 text-left hover:bg-gg-gray-700 hover:text-white ${planFilter === p.value ? 'text-gg-pink' : 'text-gg-gray-300'}`}
                    data-testid={`plan-filter-${p.value}`}
                  >
                    <span>{p.label}</span>
                    {/* How many people each choice shows with the other
                        filters as they are (each person is in exactly one). */}
                    <span className="text-gg-gray-500">
                      {listMeta.plan_counts
                        ? (p.value === 'all'
                          ? Object.values(listMeta.plan_counts).reduce((a, b) => a + b, 0)
                          : listMeta.plan_counts[p.value]).toLocaleString('en-US')
                        : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="relative">
            <button
              onClick={() => setShowSortDropdown(!showSortDropdown)}
              className="flex items-center gap-2 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white"
            >
              <span>Sort{sortField ? `: ${SORT_FIELD_LABELS[sortField][sortDir]}` : ''}</span>
              <ChevronDown size={16} />
            </button>
            {showSortDropdown && (
              <div className="absolute right-0 top-full mt-1 bg-gg-gray-800 border border-gg-gray-700 rounded-lg shadow-xl z-10 min-w-[200px]">
                {sortField && (
                  <button
                    onClick={() => { setSortField(null); setShowSortDropdown(false) }}
                    className="block w-full px-4 py-2 text-left text-gg-gray-400 hover:bg-gg-gray-700 hover:text-white border-b border-gg-gray-700"
                  >
                    Clear sort
                  </button>
                )}
                {SORT_FIELDS.map(field => (
                  <button
                    key={field}
                    onClick={() => { setSortField(field); setSortDir(SORT_FIELD_DEFAULT_DIR[field]); setShowSortDropdown(false) }}
                    className={`block w-full px-4 py-2 text-left hover:bg-gg-gray-700 hover:text-white ${sortField === field ? 'text-gg-pink' : 'text-gg-gray-300'}`}
                  >
                    {SORT_FIELD_LABELS[field][SORT_FIELD_DEFAULT_DIR[field]]}
                  </button>
                ))}
              </div>
            )}
          </div>
          {sortField && (
            <button
              onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
              title="Reverse sort direction"
              className="flex items-center justify-center border rounded-lg px-3 py-3 btn-fill-gray"
            >
              {sortDir === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
            </button>
          )}
        </div>

        {/* Next payment (owner 12/21): a from/to range of US Central days
            plus quick picks; only real upcoming charges match. */}
        <div className="flex flex-wrap items-center gap-2 mb-3" data-testid="next-payment-filter">
          <span className="text-gg-gray-300 text-sm font-medium mr-1">Next payment:</span>
          <label className="flex items-center gap-1 text-gg-gray-400 text-sm">
            From
            <input
              type="date"
              value={npFrom}
              max={npTo || undefined}
              onChange={(e) => setNpFrom(e.target.value)}
              className="bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-2 py-2 text-white text-sm"
              data-testid="next-payment-from"
            />
          </label>
          <label className="flex items-center gap-1 text-gg-gray-400 text-sm">
            To
            <input
              type="date"
              value={npTo}
              min={npFrom || undefined}
              onChange={(e) => setNpTo(e.target.value)}
              className="bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-2 py-2 text-white text-sm"
              data-testid="next-payment-to"
            />
          </label>
          {QUICK_PICKS.map(q => (
            <button
              key={q.value}
              onClick={() => applyQuickPick(q.value)}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${quickPickOn === q.value ? 'btn-fill-pink' : 'btn-fill-gray'}`}
              data-testid={`quick-pick-${q.value}`}
            >
              {q.label}
            </button>
          ))}
          <button
            onClick={() => setPastDueOnly(v => !v)}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${pastDueOnly ? 'btn-fill-red' : 'btn-fill-gray'}`}
            data-testid="past-due-only"
          >
            Past due only
          </button>
          {(npFrom || npTo || pastDueOnly || planFilter !== 'all') && (
            <button
              onClick={() => { setNpFrom(''); setNpTo(''); setPastDueOnly(false); setPlanFilter('all') }}
              className="rounded-lg px-3 py-2 text-sm font-medium btn-fill-gray"
              data-testid="clear-plan-payment-filters"
            >
              Clear
            </button>
          )}
          {refreshing && <Loader2 className="animate-spin text-gg-gray-400" size={16} />}
        </div>
        <p className="text-gg-gray-300 text-sm mb-6" data-testid="list-summary">
          {listError ? <span className="text-red-400">{listError}</span> : summaryLine(listMeta.summary, listMeta.all_users_count || users.length)}
        </p>

        {/* Users Table */}
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gg-gray-700">
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">User</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Type</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Plan</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Status</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Sub</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Price</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Billing</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">
                    <button
                      onClick={() => {
                        if (sortField === 'next_payment') setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
                        else { setSortField('next_payment'); setSortDir('asc') }
                      }}
                      className="flex items-center gap-1 hover:text-white"
                      title="Sort by next payment date"
                      data-testid="sort-next-payment"
                    >
                      Next payment
                      {sortField === 'next_payment' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  </th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Promo / Trial</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Last Active</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Activity (30d)</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Joined</th>
                  <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Referred By</th>
                  {canEdit && <th className="text-left py-2 px-2 text-gg-gray-400 font-medium text-xs">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {sortedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 14 : 13} className="text-center py-8 text-gg-gray-400">
                      No users found
                    </td>
                  </tr>
                ) : (
                  sortedUsers.map(user => (
                    <>
                      <tr key={user.id} className="border-b border-gg-gray-800 hover:bg-gg-gray-800/50">
                        <td className="py-2 px-2">
                          <div>
                            <p className="text-white font-medium text-xs">{user.first_name} {user.last_name}</p>
                            <p className="text-gg-gray-500 text-[10px]">{user.email}</p>
                            {/* Owner 11/2: phone on the card next to the email. */}
                            <p className="text-gg-gray-500 text-[10px]">{user.phone || 'No phone'}</p>
                            <Link href={`/admin/users/${user.id}`} className="text-gg-pink text-[10px] hover:underline">View</Link>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          {editingUser === user.id ? (
                            <div className="space-y-1">
                              <select
                                value={editForm.account_type}
                                onChange={(e) => setEditForm(prev => ({ ...prev, account_type: e.target.value }))}
                                className="bg-gg-gray-800 border border-gg-gray-600 rounded px-2 py-1 text-white text-xs w-full"
                              >
                                {ACCOUNT_TYPES.map(type => (
                                  <option key={type.value} value={type.value}>{type.label}</option>
                                ))}
                              </select>
                              {/* Access override — grants MORE access than
                                  the plan includes. Billing is untouched. */}
                              <select
                                value={editForm.access_override || ''}
                                onChange={(e) => setEditForm(prev => ({ ...prev, access_override: e.target.value }))}
                                className="bg-gg-gray-800 border border-gg-pink/60 rounded px-2 py-1 text-white text-xs w-full"
                                title="Grant access above their plan. Does not change billing."
                              >
                                {OVERRIDE_OPTIONS.map(o => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </select>
                              {FIRM_OVERRIDES.includes(editForm.access_override || '') && (
                                <select
                                  value={editForm.access_override_firm_id || ''}
                                  onChange={(e) => setEditForm(prev => ({ ...prev, access_override_firm_id: e.target.value }))}
                                  className="bg-gg-gray-800 border border-gg-gray-600 rounded px-2 py-1 text-white text-xs w-full"
                                >
                                  <option value="">Select firm…</option>
                                  {firms.map(f => (
                                    <option key={f.id} value={f.id}>{f.name}</option>
                                  ))}
                                </select>
                              )}
                              {user.management_firm_id && (
                                <input
                                  type="text"
                                  value={firmWebsiteEdit}
                                  onChange={(e) => setFirmWebsiteEdit(e.target.value)}
                                  placeholder="Firm website (required), e.g. yourfirm.com"
                                  title="The firm's website. Saved for everyone in this firm."
                                  data-testid={`firm-website-input-${user.id}`}
                                  className="bg-white border border-gg-gray-300 rounded px-2 py-1 text-gg-black text-xs w-full"
                                />
                              )}
                              {user.management_firm_id && (
                                <input
                                  type="tel"
                                  value={firmPhoneEdit}
                                  onChange={(e) => setFirmPhoneEdit(e.target.value)}
                                  placeholder="Firm phone (required)"
                                  title="The firm's office phone. Saved for everyone in this firm."
                                  data-testid={`firm-phone-input-${user.id}`}
                                  className="bg-white border border-gg-gray-300 rounded px-2 py-1 text-gg-black text-xs w-full"
                                />
                              )}
                              {editForm.access_override && (
                                <input
                                  type="text"
                                  value={editForm.access_override_reason || ''}
                                  onChange={(e) => setEditForm(prev => ({ ...prev, access_override_reason: e.target.value }))}
                                  placeholder="Reason"
                                  className="bg-gg-gray-800 border border-gg-gray-600 rounded px-2 py-1 text-white text-xs w-full"
                                />
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {getAccountTypeBadge(user.account_type)}
                              {user.firm_name && (
                                <div className="max-w-[180px]" data-testid={`firm-line-${user.id}`}>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {user.firm_has_logo && (
                                      <FirmLogo firmId={user.management_firm_id} version={user.firm_logo_v} size={18} name={user.firm_name} />
                                    )}
                                    <p className="text-white text-[10px] font-medium truncate" title={user.firm_name}>{user.firm_name}</p>
                                  </div>
                                  {websiteHref(user.firm_website) ? (
                                    <a
                                      href={websiteHref(user.firm_website)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block text-gg-pink text-[10px] hover:underline truncate"
                                      title={user.firm_website || undefined}
                                    >
                                      {websiteLabel(user.firm_website)}
                                    </a>
                                  ) : user.firm_website ? (
                                    <p className="text-gg-gray-300 text-[10px] truncate">{user.firm_website}</p>
                                  ) : (
                                    <p className="text-amber-400 text-[10px]" data-testid={`firm-website-missing-${user.id}`}>Website: Missing</p>
                                  )}
                                  {!user.firm_phone && (
                                    <p className="text-amber-400 text-[10px]" data-testid={`firm-phone-missing-${user.id}`}>Phone: Missing</p>
                                  )}
                                </div>
                              )}
                              {user.access_override && (
                                <p
                                  className={`text-[10px] ${user.access_override_active === false ? 'text-yellow-500' : 'text-gg-pink'}`}
                                  title={user.access_override_reason || ''}
                                >
                                  ⬆ {OVERRIDE_OPTIONS.find(o => o.value === user.access_override)?.label || user.access_override}
                                  {user.access_override_active === false ? ' (expired)' : ''}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          {getPlanCell(user)}
                        </td>
                        <td className="py-2 px-2">
                          {editingUser === user.id ? (
                            <select
                              value={editForm.is_active ? 'active' : 'inactive'}
                              onChange={(e) => setEditForm(prev => ({ ...prev, is_active: e.target.value === 'active' }))}
                              className="bg-gg-gray-800 border border-gg-gray-600 rounded px-2 py-1 text-white text-xs"
                            >
                              <option value="active">Active</option>
                              <option value="inactive">Inactive</option>
                            </select>
                          ) : (
                            <div className="flex items-center gap-1">
                              {user.is_active ? (
                                <span className="flex items-center gap-1 text-green-400 text-xs"><UserCheck size={12} /> Active</span>
                              ) : (
                                <span className="flex items-center gap-1 text-red-400 text-xs"><UserX size={12} /> Inactive</span>
                              )}
                              {user.is_verified && <Shield size={10} className="text-blue-400" />}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <button onClick={() => toggleExpand(user.id)} className="flex items-center gap-1">
                            {getSubscriptionStatusBadge(user.subscription_status, user.subscription_count)}
                            {user.subscription_count > 0 && <span className="text-gg-gray-400 text-[10px] ml-1">({user.subscription_count})</span>}
                          </button>
                          <div className="mt-1">{getSourceCell(user)}</div>
                        </td>
                        <td className="py-2 px-2">
                          {/* total_monthly is always a monthly-equivalent now (backend
                              divides every annual row by 12 — owner correction
                              2026-08-16: annual rows store the FULL ANNUAL total, for
                              every plan type, not just basic_state/premium_state). It
                              used to pair the raw per-row price with a suffix keyed off
                              subscriptions[0].billing_cycle, which mislabeled any user
                              whose rows didn't all share one cycle. Always "/mo" now — the
                              value is unconditionally monthly, so the label always matches it. */}
                          {user.total_monthly > 0 ? (
                            <span className="text-green-400 text-xs">{formatCurrency(user.total_monthly)}/mo</span>
                          ) : user.subscription_count > 0 ? (
                            <span className="text-orange-400 text-xs">$0</span>
                          ) : (
                            <span className="text-gg-gray-500 text-xs">–</span>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          {user.subscriptions.length > 0 ? (
                            <div>
                              <span className={`text-xs ${user.subscriptions[0].billing_cycle === 'annual' ? 'text-purple-400' : 'text-blue-400'}`}>{user.subscriptions[0].billing_cycle === 'annual' ? 'Annual' : 'Monthly'}</span>
                              {user.subscriptions[0].current_period_end && (
                                <div className={`text-[10px] ${new Date(user.subscriptions[0].current_period_end) < new Date() ? 'text-red-400' : 'text-gg-gray-500'}`}>{formatDate(user.subscriptions[0].current_period_end)}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-gg-gray-500 text-xs">–</span>
                          )}
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap" data-testid={`next-payment-${user.id}`}>
                          {(() => {
                            const c = nextPaymentCell(user.next_payment, billDate)
                            const mainCls = c.tone === 'bad' ? 'text-red-400 font-semibold'
                              : c.tone === 'warn' ? 'text-yellow-400'
                              : c.tone === 'muted' ? 'text-gg-gray-500' : 'text-white'
                            return (
                              <div>
                                <span className={`text-xs ${mainCls}`}>{c.main}</span>
                                {c.sub && <div className={`text-[10px] ${c.tone === 'normal' ? 'text-green-400' : 'text-gg-gray-500'}`}>{c.sub}</div>}
                              </div>
                            )
                          })()}
                        </td>
                        <td className="py-2 px-2">
                          {user.subscriptions.length > 0 && user.subscriptions[0].promo_code ? (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-pink-500/20 text-pink-400">{user.subscriptions[0].promo_code}</span>
                          ) : null}
                          {user.subscription_status === 'trialing' && user.subscriptions.length > 0 && user.subscriptions[0].current_period_end && Math.ceil((new Date(user.subscriptions[0].current_period_end).getTime() - Date.now()) / 86400000) > 0 ? (
                            <span className={`text-[10px] font-medium ${Math.ceil((new Date(user.subscriptions[0].current_period_end).getTime() - Date.now()) / 86400000) <= 7 ? 'text-red-400' : Math.ceil((new Date(user.subscriptions[0].current_period_end).getTime() - Date.now()) / 86400000) <= 14 ? 'text-yellow-400' : 'text-green-400'}`}>{' '}{Math.ceil((new Date(user.subscriptions[0].current_period_end).getTime() - Date.now()) / 86400000)}d trial</span>
                          ) : null}
                          {!(user.subscriptions.length > 0 && user.subscriptions[0].promo_code) && user.subscription_status !== 'trialing' ? (
                            <span className="text-gg-gray-500 text-xs">–</span>
                          ) : null}
                        </td>
                        <td className="py-2 px-2 text-xs">
                          {user.usage?.last_active_at ? (
                            <span
                              className={
                                (Date.now() - new Date(user.usage.last_active_at).getTime()) / 86400000 <= 7
                                  ? 'text-green-400'
                                  : 'text-gg-gray-300'
                              }
                              title={formatDate(user.usage.last_active_at)}
                            >
                              {timeAgo(user.usage.last_active_at)}
                            </span>
                          ) : (
                            // "—" not "Never": activity collection began
                            // 2026-06-07, so a blank can mean "went quiet
                            // before we measured", not "never used it".
                            <span className="text-gg-gray-600" title="No activity recorded (tracking began Jun 7, 2026)">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-xs">
                          {user.usage && user.usage.requests_30 > 0 ? (
                            <span className="text-gg-gray-300">
                              {user.usage.active_days_30}d
                              <span className="text-gg-gray-500"> · {user.usage.requests_30.toLocaleString()} req</span>
                            </span>
                          ) : (
                            <span className="text-gg-gray-600">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-gg-gray-400 text-xs">{formatDate(user.created_at)}</td>
                        <td className="py-2 px-2">
                          {user.referred_by ? (
                            <span className="text-gg-gray-300 text-xs">{user.referred_by.first_name} {user.referred_by.last_name}</span>
                          ) : user.sales_rep ? (
                            <span className="text-gg-gray-300 text-xs">{user.sales_rep.first_name} {user.sales_rep.last_name}</span>
                          ) : (
                            <span className="text-gg-gray-500 text-xs">–</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-2 px-2">
                            {editingUser === user.id ? (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleSave(user.id)}
                                  disabled={saving}
                                  className="p-1 text-green-400 hover:bg-green-500/20 rounded"
                                >
                                  {saving ? <Loader2 className="animate-spin" size={16} /> : <Check size={16} />}
                                </button>
                                <button
                                  onClick={handleCancel}
                                  className="p-1 text-red-400 hover:bg-red-500/20 rounded"
                                >
                                  <X size={16} />
                                </button>
                              </div>
                            ) : (
                              <div className="flex gap-1">
                                <button
                                  onClick={() => handleEdit(user)}
                                  title="Edit"
                                  className="p-1 text-gg-gray-400 hover:text-white hover:bg-gg-gray-700 rounded"
                                >
                                  <Edit2 size={16} />
                                </button>
                                {user.has_qr && (
                                  <button
                                    onClick={() => void downloadQr(user)}
                                    disabled={qrBusy === user.id}
                                    title="Download referral QR code"
                                    data-testid={`qr-download-${user.id}`}
                                    className="p-1 text-gg-gray-400 hover:text-white hover:bg-gg-gray-700 rounded"
                                  >
                                    {qrBusy === user.id ? <Loader2 className="animate-spin" size={16} /> : <QrCode size={16} />}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                      {/* Expanded Subscription + Payment Details */}
                      {expandedUser === user.id && (
                        <tr key={`${user.id}-subs`} className="bg-gg-gray-800/30">
                          <td colSpan={canEdit ? 14 : 13} className="py-3 px-8">
                            <div className="text-sm space-y-4">
                              {canEdit && (
                                <div className="bg-gg-gray-800 rounded-lg p-4">
                                  <FreeAccountControl
                                    userId={user.id}
                                    accountType={user.account_type}
                                    isSelf={currentUser?.id === user.id}
                                    current={user}
                                    onChange={(next) => setUsers(prev => prev.map(u => (u.id === user.id ? { ...u, ...next } : u)))}
                                  />
                                </div>
                              )}
                              {user.subscriptions && user.subscriptions.length > 0 && (
                                <div>
                                  <p className="text-gg-gray-400 mb-2 font-medium">Subscriptions:</p>
                                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {user.subscriptions.map((sub, idx) => (
                                      <div key={idx} className="bg-gg-gray-800 rounded px-3 py-2">
                                        <div className="flex items-center justify-between">
                                          <span className="text-white">
                                            {sub.county ? `${sub.county} County, ${sub.state}` : sub.state}
                                          </span>
                                          <div className="flex items-center gap-2">
                                            <span className={`px-2 py-0.5 rounded text-xs ${
                                              sub.status === 'active' ? 'bg-green-500/20 text-green-400' :
                                              sub.status === 'trialing' ? 'bg-yellow-500/20 text-yellow-400' :
                                              'bg-gray-500/20 text-gray-400'
                                            }`}>
                                              {sub.status === 'trialing' ? 'trialing' : sub.status}
                                            </span>
                                            {rowPrice(sub).pays ? (
                                              <span className="text-gg-gray-400 text-xs">
                                                ${formatCurrency(rowPrice(sub).pays as number)}/{sub.billing_cycle === 'annual' ? 'yr' : 'mo'}
                                                {rowPrice(sub).list != null && <> · list ${formatCurrency(rowPrice(sub).list as number)}</>}
                                              </span>
                                            ) : null}
                                          </div>
                                        </div>
                                        <div className="flex items-center gap-3 mt-1 text-xs text-gg-gray-500">
                                          {sub.payment_method && (
                                            <span>via {sub.payment_method === 'stripe' ? 'Stripe' : sub.payment_method === 'apple' ? 'Apple' : sub.payment_method}</span>
                                          )}
                                          {sub.current_period_end && (
                                            <span>
                                              {sub.status === 'cancelled' || sub.status === 'expired' ? 'Expires' : 'Renews'}: {formatDate(sub.current_period_end)}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Payment / Invoice History */}
                              <div>
                                <p className="text-gg-gray-400 mb-2 font-medium">Payment History:</p>
                                {loadingPayments === user.id ? (
                                  <div className="flex items-center gap-2 text-gg-gray-500 text-xs">
                                    <Loader2 className="animate-spin" size={14} /> Loading payments…
                                  </div>
                                ) : (() => {
                                  const history = paymentHistory[user.id]
                                  if (!history) {
                                    return <p className="text-gg-gray-500 text-xs">No payment data loaded.</p>
                                  }
                                  if (history.payments.length === 0) {
                                    return (
                                      <p className="text-gg-gray-500 text-xs">
                                        No payments on record.
                                        {history.stripe_error && <span className="text-red-400 ml-1">(Stripe: {history.stripe_error})</span>}
                                      </p>
                                    )
                                  }
                                  return (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-xs">
                                        <thead>
                                          <tr className="text-gg-gray-500 text-left">
                                            <th className="py-1 pr-4 font-medium">Date</th>
                                            <th className="py-1 pr-4 font-medium">Source</th>
                                            <th className="py-1 pr-4 font-medium">Description</th>
                                            <th className="py-1 pr-4 font-medium">Amount</th>
                                            <th className="py-1 pr-4 font-medium">Status</th>
                                            <th className="py-1 pr-4 font-medium">Invoice</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {history.payments.map((p, idx) => {
                                            const amount = p.amount_paid ?? p.amount_due ?? 0
                                            const desc = p.source === 'apple'
                                              ? [p.subscription_type, p.county ? `${p.county} County, ${p.state}` : p.state].filter(Boolean).join(' — ')
                                              : (p.description || p.number || '—')
                                            return (
                                              <tr key={`${p.source}-${p.id}-${idx}`} className="border-t border-gg-gray-800">
                                                <td className="py-1 pr-4 text-gg-gray-300 whitespace-nowrap">{p.created ? formatDate(p.created) : '—'}</td>
                                                <td className="py-1 pr-4 text-gg-gray-400">{p.source === 'apple' ? 'Apple' : 'Stripe'}</td>
                                                <td className="py-1 pr-4 text-gg-gray-300">{desc || '—'}</td>
                                                <td className="py-1 pr-4 text-green-400 whitespace-nowrap">{formatCurrency(amount)} {p.currency?.toUpperCase()}</td>
                                                <td className="py-1 pr-4">
                                                  <span className={`px-2 py-0.5 rounded ${
                                                    p.status === 'paid' || p.status === 'active' ? 'bg-green-500/20 text-green-400' :
                                                    p.status === 'open' || p.status === 'trialing' ? 'bg-yellow-500/20 text-yellow-400' :
                                                    'bg-gray-500/20 text-gray-400'
                                                  }`}>
                                                    {p.status || 'unknown'}
                                                  </span>
                                                </td>
                                                <td className="py-1 pr-4">
                                                  {p.hosted_invoice_url ? (
                                                    <a href={p.hosted_invoice_url} target="_blank" rel="noopener noreferrer" className="text-gg-pink hover:underline">View</a>
                                                  ) : p.invoice_pdf ? (
                                                    <a href={p.invoice_pdf} target="_blank" rel="noopener noreferrer" className="text-gg-pink hover:underline">PDF</a>
                                                  ) : (
                                                    <span className="text-gg-gray-600">—</span>
                                                  )}
                                                </td>
                                              </tr>
                                            )
                                          })}
                                        </tbody>
                                      </table>
                                      {history.stripe_error && (
                                        <p className="text-red-400 text-[11px] mt-1">Stripe: {history.stripe_error}</p>
                                      )}
                                    </div>
                                  )
                                })()}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}


/**
 * Pulls fresh prices for every active Stripe subscription via
 * POST /api/admin/refresh-all-stripe-prices, then refreshes the table.
 * Use this before running commission reports / bookkeeping so the
 * displayed amounts reflect the actual Stripe-billed price (incl.
 * promo codes + annual discounts). Apple IAP subs already show the
 * grandfathered price captured at signup; not refreshable from here
 * because Apple subscription prices don't change without user
 * re-acceptance.
 */
function RefreshStripePricesButton({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const refresh = async () => {
    setBusy(true)
    setResult(null)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/admin/refresh-all-stripe-prices`, {
        method: 'POST',
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.detail || `HTTP ${res.status}`)
      }
      const body = await res.json()
      setResult({
        kind: 'ok',
        text: `Synced ${body.synced} of ${body.stripe_subscriptions_processed} Stripe subs${body.failed > 0 ? ` (${body.failed} failed)` : ''}`,
      })
      onDone()
    } catch (e: any) {
      setResult({ kind: 'err', text: e?.message || String(e) })
    } finally {
      setBusy(false)
      // Auto-clear toast after 6s
      setTimeout(() => setResult(null), 6000)
    }
  }

  return (
    <div className="flex items-center gap-3">
      {result && (
        <span className={`text-xs ${result.kind === 'ok' ? 'text-green-300' : 'text-red-300'}`}>
          {result.text}
        </span>
      )}
      <button
        onClick={refresh}
        disabled={busy}
        title="Pull current prices from Stripe so commission/bookkeeping math reflects what customers are actually billed"
        className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition ${
          busy
            ? 'btn-fill-gray cursor-wait'
            : 'btn-fill-pink'
        }`}
      >
        {busy ? (
          <Loader2 size={14} className="animate-spin" />
        ) : (
          <RefreshCw size={14} />
        )}
        {busy ? 'Refreshing prices…' : 'Refresh prices from Stripe'}
      </button>
    </div>
  )
}
