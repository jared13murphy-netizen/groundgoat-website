'use client'

// Owner 12/7: what each Ground Goat person is owed for referrals.
// Plan: 50% of each subscription payment in the subscriber's first year,
// 25% in the second year, then nothing. Upgrades and one-off purchases never
// count, and nothing more is earned once a subscriber cancels. The numbers
// come from the server's ledger of money actually received; this screen only
// shows them and records when the owner paid.

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'

import { referralCountsLine, type ReferralCounts } from '@/lib/referralRows'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

type Referred = {
  user_id: string; email: string; name: string; signed_up_at: string | null
  status: string; cancelled_at: string | null; period_end: string | null
  billing_cycle: string | null; pays_by: string | null
  first_paid_at: string | null; last_paid_at: string | null
  collected: number; earned: number; owed: number; paid: number
  stage: 'not_started' | 'year1' | 'year2' | 'ended'
  year1_ends: string | null; year2_ends: string | null
  group?: string; label?: string; trial_ends?: string | null
}
type Payment = {
  id: string; amount: number; charges: number; paid_at: string | null
  method: string | null; reference: string | null; notes: string | null
}
type Person = {
  user_id: string; email: string; name: string; account_type: string
  rate_year1: number; rate_year2: number
  referred: Referred[]; referred_count: number; paying_count: number; counts?: ReferralCounts
  earned: number; owed: number; paid: number; payments: Payment[]
}
type Data = { people: Person[]; totals: { owed: number; paid: number } }

const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0) // num-ok: commission bill money (cents)
const day = (s: string | null) =>
  s ? new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'
const pct = (r: number) => `${Math.round(r * 100)}%` // num-ok: commission rate
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  paying: { text: 'Paying', cls: 'bg-green-600 text-white' },
  trialing: { text: 'Free trial', cls: 'bg-blue-600 text-white' },
  cancelling: { text: 'Cancelled — ends soon', cls: 'bg-amber-500 text-black' },
  past_due: { text: 'Payment failed', cls: 'bg-amber-500 text-black' },
  trial_cancelled: { text: 'Cancelled in trial', cls: 'bg-red-600 text-white' },
  cancelled: { text: 'Cancelled', cls: 'bg-red-600 text-white' },
  free: { text: 'Free account', cls: 'bg-gg-gray-700 text-white' },
  never_subscribed: { text: 'Never subscribed', cls: 'bg-gg-gray-700 text-white' },
}

export function stageText(r: Pick<Referred, 'stage' | 'year1_ends' | 'year2_ends' | 'status'>, y1: number, y2: number): string {
  if (r.stage === 'year1') return `Year 1 — ${pct(y1)} until ${day(r.year1_ends)}`
  if (r.stage === 'year2') return `Year 2 — ${pct(y2)} until ${day(r.year2_ends)}`
  if (r.stage === 'not_started') return r.status === 'trialing' ? 'Starts at first payment' : 'No payment yet'
  return 'No more commission'
}

export default function StaffCommissions() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [paying, setPaying] = useState<Person | null>(null)
  const [form, setForm] = useState({ paid_on: today(), method: 'Check', reference: '', notes: '' })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async (refresh = false) => {
    const token = safeStorage.get('auth_token')
    if (!token) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/admin/commissions/staff${refresh ? '?refresh=true' : ''}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.status === 403) { setError('Only the owner can see commissions.'); setData(null); return }
      if (!res.ok) throw new Error()
      setData(await res.json())
    } catch {
      setError('Could not load commissions. Try again.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const toggle = (id: string) =>
    setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const startPay = (p: Person) => {
    setForm({ paid_on: today(), method: 'Check', reference: '', notes: '' })
    setFormError('')
    setPaying(p)
  }

  const savePayment = async () => {
    if (!paying) return
    const token = safeStorage.get('auth_token')
    setSaving(true)
    setFormError('')
    try {
      const res = await fetch(`${API_URL}/api/admin/commissions/${paying.user_id}/pay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        setFormError(j.detail || 'Could not save the payment.')
        return
      }
      setPaying(null)
      await load()
    } catch {
      setFormError('Could not save the payment.')
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div className="card text-white">{error}</div>
  if (!data) return <div className="card text-gg-gray-400">Loading commissions…</div>

  return (
    <>
      <div className="card mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-gg-gray-400 mb-1">Total owed to Ground Goat people right now</p>
            <p className="text-4xl font-bold text-white" data-testid="total-owed">{money(data.totals.owed)}</p>
            <p className="text-gg-gray-400 text-sm mt-1">Paid to date: {money(data.totals.paid)}</p>
          </div>
          <button
            onClick={() => load(true)}
            disabled={busy}
            className="px-4 py-2 rounded-lg font-semibold bg-[#E4E4E7] text-black disabled:opacity-60"
          >
            <RefreshCw size={16} className={`inline-block mr-2 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Checking…' : 'Re-check payments'}
          </button>
        </div>
        <p className="text-gg-gray-400 text-sm mt-4">
          50% of each subscription payment in a subscriber&apos;s first year, 25% in the second year, then nothing.
          The free trial, upgrades and mailing lists do not count. Nothing more is earned after a subscriber cancels.
        </p>
      </div>

      <div className="space-y-4">
        {data.people.map((p) => {
          const isOpen = open.has(p.user_id)
          return (
            <div key={p.user_id} className="card" data-testid="commission-person">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <button onClick={() => toggle(p.user_id)} className="flex items-center gap-3 text-left">
                  {isOpen ? <ChevronDown size={20} className="text-gg-gray-400" /> : <ChevronRight size={20} className="text-gg-gray-400" />}
                  <div>
                    <p className="text-white font-semibold text-lg">{p.name || p.email}</p>
                    <p className="text-gg-gray-400 text-sm">
                      {p.email} · {p.referred_count} referred · {p.counts ? referralCountsLine(p.counts) : `${p.paying_count} paying`} · {pct(p.rate_year1)} year 1, {pct(p.rate_year2)} year 2
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <p className="text-gg-gray-400 text-xs">Paid to date</p>
                    <p className="text-white font-semibold">{money(p.paid)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-gg-gray-400 text-xs">Owed now</p>
                    <p className="text-2xl font-bold text-white">{money(p.owed)}</p>
                  </div>
                  <button
                    onClick={() => startPay(p)}
                    disabled={p.owed <= 0}
                    className="px-4 py-2 rounded-lg font-semibold bg-gg-pink text-gg-black disabled:bg-gg-gray-700 disabled:text-gg-gray-400"
                  >
                    Record payment
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="mt-5 border-t border-gg-gray-700 pt-4">
                  {p.referred.length === 0 ? (
                    <p className="text-gg-gray-400 text-sm">No one referred yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-gg-gray-400 text-left">
                            <th className="py-2 pr-4 font-medium">Referred</th>
                            <th className="py-2 pr-4 font-medium">Status today</th>
                            <th className="py-2 pr-4 font-medium">First payment</th>
                            <th className="py-2 pr-4 font-medium">Commission</th>
                            <th className="py-2 pr-4 font-medium text-right">Collected</th>
                            <th className="py-2 pr-4 font-medium text-right">Earned</th>
                            <th className="py-2 font-medium text-right">Owed</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.referred.map((r) => {
                            const s = STATUS_LABEL[r.status] || { text: r.status, cls: 'bg-gg-gray-700 text-white' }
                            return (
                              <tr key={r.user_id} className="border-t border-gg-gray-800 text-white">
                                <td className="py-2 pr-4">
                                  <div>{r.name || r.email}</div>
                                  <div className="text-gg-gray-400 text-xs">{r.email} · signed up {day(r.signed_up_at)}</div>
                                </td>
                                <td className="py-2 pr-4">
                                  <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${s.cls}`}>{s.text}</span>
                                  {r.group === 'trial' && (
                                    <div className="text-gg-gray-300 text-xs mt-1">{r.label}</div>
                                  )}
                                  {r.cancelled_at && (
                                    <div className="text-gg-gray-400 text-xs mt-1">cancelled {day(r.cancelled_at)}</div>
                                  )}
                                </td>
                                <td className="py-2 pr-4">{day(r.first_paid_at)}</td>
                                <td className="py-2 pr-4">{stageText(r, p.rate_year1, p.rate_year2)}</td>
                                <td className="py-2 pr-4 text-right">{money(r.collected)}</td>
                                <td className="py-2 pr-4 text-right">{money(r.earned)}</td>
                                <td className="py-2 text-right font-semibold">{money(r.owed)}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <p className="text-white font-semibold mt-5 mb-2">Payments made</p>
                  {p.payments.length === 0 ? (
                    <p className="text-gg-gray-400 text-sm">Never paid.</p>
                  ) : (
                    <ul className="space-y-1 text-sm text-white">
                      {p.payments.map((x) => (
                        <li key={x.id}>
                          {day(x.paid_at)} — {money(x.amount)} · {x.method || 'paid'}
                          {x.reference ? ` · ${x.reference}` : ''}
                          {x.notes ? <span className="text-gg-gray-400"> · {x.notes}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {paying && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center px-4">
          <div className="bg-gg-gray-900 border border-gg-gray-700 rounded-xl w-full max-w-md p-6">
            <h2 className="text-white text-xl font-bold mb-1">Record payment to {paying.name || paying.email}</h2>
            <p className="text-gg-gray-400 text-sm mb-5">
              This marks everything owed through the paid date — <span className="text-white font-semibold">{money(paying.owed)}</span> as of today — as paid.
            </p>
            <label className="block text-gg-gray-400 text-sm mb-1">Date paid</label>
            <input
              type="date" value={form.paid_on} max={today()}
              onChange={(e) => setForm({ ...form, paid_on: e.target.value })}
              className="w-full bg-gg-black border border-gg-gray-700 rounded-lg px-3 py-2 text-white mb-4"
            />
            <label className="block text-gg-gray-400 text-sm mb-1">How you paid</label>
            <select
              value={form.method}
              onChange={(e) => setForm({ ...form, method: e.target.value })}
              className="w-full bg-gg-black border border-gg-gray-700 rounded-lg px-3 py-2 text-white mb-4"
            >
              {['Check', 'Direct deposit', 'Payroll', 'Venmo', 'Cash', 'Other'].map((m) => <option key={m}>{m}</option>)}
            </select>
            <label className="block text-gg-gray-400 text-sm mb-1">Check number or reference (optional)</label>
            <input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              className="w-full bg-gg-black border border-gg-gray-700 rounded-lg px-3 py-2 text-white mb-4"
            />
            <label className="block text-gg-gray-400 text-sm mb-1">Note (optional)</label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full bg-gg-black border border-gg-gray-700 rounded-lg px-3 py-2 text-white mb-4"
            />
            {formError && <p className="text-red-400 text-sm mb-3">{formError}</p>}
            <button
              onClick={savePayment}
              disabled={saving}
              className="w-full px-4 py-3 rounded-lg font-semibold bg-gg-pink text-gg-black disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Mark as paid'}
            </button>
            <button onClick={() => setPaying(null)} className="block mx-auto mt-4 text-gg-gray-400 text-sm">
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  )
}
