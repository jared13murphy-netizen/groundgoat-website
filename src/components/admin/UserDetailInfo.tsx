'use client'

/**
 * Admin > Users > View: everything Ground Goat already keeps about one
 * person (owner 12/13: "I need to see more information on users… company
 * name, website, and all other management firm data"). Read-only; fed by
 * GET /api/admin/users/{id}/details.
 */
import Link from 'next/link'
import { planRowNote, planRowWhere } from '@/lib/userPlanNote'
import { websiteHref, websiteLabel, phoneLabel } from '@/lib/firmWebsite'
import FirmLogo from '@/components/admin/FirmLogo'
import { billDate } from '@/lib/billDate'
import { rowPrice } from '@/lib/billedPrice'
import { nextPaymentCell, type NextPayment } from '@/lib/manageUsersFilters'

export interface FirmMember {
  id: string
  name: string
  email: string
  phone: string | null
  role: string
  is_active: boolean
  has_signed_in: boolean
  invite_pending: boolean
  last_login: string | null
  added_at: string | null
  map_it_on: boolean
}

export interface FirmDetail {
  id: string
  name: string
  email: string | null
  phone: string | null
  address: string | null
  website: string | null
  home_state: string | null
  home_county: string | null
  signup_source: string | null
  signup_medium: string | null
  signup_campaign: string | null
  logo_url: string | null
  subscription_status: string | null
  billing_cycle: string | null
  seats_paid: number | null
  seats_used: number
  promo_code: string | null
  had_trial: boolean
  has_logo: boolean
  logo_updated_at: string | null
  report_name: string | null
  created_at: string | null
  billed_in_stripe: boolean
  plan_states: string[]
  admins: { id: string; name: string; email: string }[]
  members: FirmMember[]
}

export interface UserDetails {
  user: {
    id: string
    email: string
    first_name: string | null
    last_name: string | null
    phone: string | null
    account_type: string
    is_active: boolean
    is_verified: boolean
    created_at: string | null
    last_login: string | null
    home_state: string | null
    home_county: string | null
    timezone: string | null
    notifications_enabled: boolean
    marketing_emails_opted_out: boolean
    subscription_count: number
    access_override?: string | null
    access_override_active?: boolean
    access_override_firm_id?: string | null
    access_override_reason?: string | null
    access_override_expires_at?: string | null
  }
  plan: {
    // Newer servers (owner 12/21): the same next charge as the Manage Users
    // list, the Command Center and the customer's own account page.
    plan_group_label?: string
    next_payment?: NextPayment | null
    states: string[]
    // Newer servers: states the plan had before it moved to every state.
    previously_states?: string[] | null
    // Newer servers: a live Basic / Premium plan covers every state (switch ON).
    nationwide?: boolean
    subscriptions: {
      plan: string | null
      state: string | null
      county: string | null
      status: string | null
      billing_cycle: string | null
      /** What the row bills after its coupon (round two 12/16). */
      price: number | null
      /** Before any coupon. */
      list_price?: number | null
      paid_through: string
      promo_code: string | null
      renews_or_ends: string | null
      started: string | null
      cancelled_at: string | null
      // Newer servers, e.g. "previously: IL, IA, MO".
      note?: string | null
    }[]
  }
  firm: FirmDetail | null
  devices: {
    signed_up_on: string | null
    last_sign_in: { at: string; from: string } | null
    app_notifications_on: boolean
    app_version_seen: { version: string | null; platform: string | null; os_version: string | null; device: string | null; at: string | null } | null
  }
  saved: {
    watchlist: number | null
    reports_made: number | null
    map_projects: number | null
    saved_reports: number | null
    saved_ground: number | null
    saved_pins: number | null
    firm_products: number | null
  }
  referral: {
    has_qr: boolean
    referral_code: string | null
    people_referred: number
    referred_by: { id: string; name: string; email: string } | null
    sales_rep: { id: string; name: string; email: string } | null
    signup_source: string | null
    signup_medium: string | null
    signup_campaign: string | null
  }
}

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  individual: 'Individual',
  firm_admin: 'Firm Admin',
  firm_user: 'Firm User',
  groundgoat_sales: 'GG Sales',
  groundgoat_sales_manager: 'GG Sales Manager',
  groundgoat_admin: 'GG Admin',
}

const PLAN_LABELS: Record<string, string> = {
  basic_state: 'Basic',
  premium_state: 'Premium',
  county: 'County',
  state: 'State',
  firm: 'Management Firm',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  trialing: 'Free trial',
  past_due: 'Payment late',
  canceled: 'Cancelled',
  cancelled: 'Cancelled',
  inactive: 'Not paying',
  incomplete: 'Payment not finished',
  expired: 'Ended',
}

function day(iso: string | null | undefined): string {
  return billDate(iso, 'short') || '—'
}

function money(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) // num-ok: bill money (cents)
}

function count(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : v.toLocaleString() // num-ok: usage count metric
}

function status(v: string | null | undefined): string {
  if (!v) return '—'
  return STATUS_LABELS[v] || v
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-gg-gray-400 mb-0.5">{label}</p>
      <div className="text-sm text-white break-words">{children}</div>
    </div>
  )
}

function Website({ value }: { value: string | null }) {
  if (!value) return <span className="text-amber-400">Missing</span>
  const href = websiteHref(value)
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-gg-pink hover:underline">{websiteLabel(value)}</a>
    : <span>{value}</span>
}

function Person({ p }: { p: { id: string; name: string; email: string } | null }) {
  if (!p) return <span className="text-gg-gray-500">—</span>
  return (
    <Link href={`/admin/users/${p.id}`} className="text-gg-pink hover:underline">
      {p.name || p.email}
    </Link>
  )
}

export default function UserDetailInfo({ d }: { d: UserDetails }) {
  const u = d.user
  const firm = d.firm
  const cameFrom = [d.referral.signup_source, d.referral.signup_medium, d.referral.signup_campaign].filter(Boolean).join(' · ')
  return (
    <>
      <div className="card mb-6" data-testid="user-account-card">
        <h2 className="text-lg font-semibold text-white mb-4">Account</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Name">{`${u.first_name || ''} ${u.last_name || ''}`.trim() || '—'}</Field>
          <Field label="Email">{u.email}</Field>
          <Field label="Phone">{u.phone || <span className="text-gg-gray-500">No phone</span>}</Field>
          <Field label="Type">{ACCOUNT_TYPE_LABELS[u.account_type] || u.account_type}</Field>
          <Field label="Status">
            {u.is_active ? <span className="text-green-400">Active</span> : <span className="text-red-400">Inactive</span>}
            {u.is_verified ? <span className="text-gg-gray-400"> · email confirmed</span> : <span className="text-yellow-500"> · email not confirmed</span>}
          </Field>
          <Field label="Joined">{day(u.created_at)}</Field>
          <Field label="Home county">{u.home_county || u.home_state ? `${u.home_county ? `${u.home_county} County, ` : ''}${u.home_state || ''}` : '—'}</Field>
          <Field label="Emails">{u.marketing_emails_opted_out ? 'Unsubscribed from updates' : 'Gets update emails'}</Field>
        </div>
        <div className="border-t border-gg-gray-700 my-5" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Signed up on">{d.devices.signed_up_on || '—'}</Field>
          <Field label="Last sign-in">
            {d.devices.last_sign_in
              ? `${d.devices.last_sign_in.from}, ${day(d.devices.last_sign_in.at)}`
              : u.last_login ? day(u.last_login)
              : <span className="text-yellow-500">Never signed in</span>}
          </Field>
          <Field label="App notifications">{d.devices.app_notifications_on ? 'On' : 'Off or app not installed'}</Field>
          <Field label="App version (last problem report)">
            {d.devices.app_version_seen
              ? `${d.devices.app_version_seen.version || '—'} on ${d.devices.app_version_seen.device || d.devices.app_version_seen.platform || 'phone'}, ${day(d.devices.app_version_seen.at)}`
              : '—'}
          </Field>
        </div>
      </div>

      <div className="card mb-6" data-testid="user-plan-card">
        <h2 className="text-lg font-semibold text-white mb-1">Plan</h2>
        <p className="text-sm text-gg-gray-400 mb-4">
          States on the plan: <span className="text-white">{firm ? 'Every state (management firm)' : d.plan.nationwide ? 'Every state' : (d.plan.states.join(', ') || 'None')}</span>
        </p>
        {d.plan.next_payment && (() => {
          const c = nextPaymentCell(d.plan.next_payment, billDate)
          return (
            <p className="text-sm text-gg-gray-400 mb-4" data-testid="user-next-payment" title={c.title || undefined}>
              Next payment:{' '}
              <span className={c.tone === 'bad' ? 'text-red-400 font-semibold' : c.tone === 'warn' ? 'text-yellow-400' : 'text-white'}>
                {c.main}{c.sub ? ` · ${c.sub}` : ''}{c.then ? ` · ${c.then}` : ''}
              </span>
              {c.title && <span className="block text-xs text-gg-gray-500">{c.title}</span>}
            </p>
          )
        })()}
        {d.plan.subscriptions.length === 0 ? (
          <p className="text-sm text-gg-gray-500">{firm ? 'Paid by the firm.' : 'No subscriptions.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gg-gray-400">
                  <th className="py-2 pr-4 font-medium">Plan</th>
                  <th className="py-2 pr-4 font-medium">Where</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Billing</th>
                  <th className="py-2 pr-4 font-medium">Price</th>
                  <th className="py-2 pr-4 font-medium">Paid through</th>
                  <th className="py-2 pr-4 font-medium">Promo</th>
                  <th className="py-2 pr-4 font-medium">Started</th>
                  <th className="py-2 font-medium">Renews / ends</th>
                </tr>
              </thead>
              <tbody>
                {d.plan.subscriptions.map((s, i) => (
                  <tr key={i} className="border-t border-gg-gray-800 text-gg-gray-200">
                    <td className="py-2 pr-4 whitespace-nowrap">{(s.plan && PLAN_LABELS[s.plan]) || s.plan || '—'}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {planRowWhere(s, d.plan.nationwide)}
                      {planRowNote(s, d.plan, i) && (
                        <div className="text-xs text-gg-gray-500 whitespace-normal">{planRowNote(s, d.plan, i)}</div>
                      )}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{status(s.status)}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{s.billing_cycle === 'annual' ? 'Annual' : s.billing_cycle === 'monthly' ? 'Monthly' : '—'}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {money(rowPrice(s, 'price').pays)}
                      {rowPrice(s, 'price').list != null && (
                        <div className="text-xs text-gg-gray-500">list price {money(rowPrice(s, 'price').list)}</div>
                      )}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{s.paid_through}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{s.promo_code || '—'}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{day(s.started)}</td>
                    <td className="py-2 whitespace-nowrap">{s.cancelled_at ? `Cancelled ${day(s.cancelled_at)}` : day(s.renews_or_ends)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {firm && (
        <div className="card mb-6" data-testid="user-firm-card">
          <div className="flex items-center gap-3 mb-4">
            {firm.has_logo && (
              <FirmLogo firmId={firm.id} version={firm.logo_updated_at ? Date.parse(firm.logo_updated_at) : 0} size={40} name={firm.name} />
            )}
            <h2 className="text-lg font-semibold text-white">Management Firm</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Company">{firm.name}</Field>
            <Field label="Website"><Website value={firm.website} /></Field>
            <Field label="Company phone">{firm.phone ? phoneLabel(firm.phone) : <span className="text-amber-400">Missing</span>}</Field>
            <Field label="Company email">{firm.email || '—'}</Field>
            <Field label="Address">{firm.address || '—'}</Field>
            <Field label="Firm admin">
              {firm.admins.length === 0 ? '—' : firm.admins.map((a, i) => (
                <span key={a.id}>{i > 0 ? ', ' : ''}<Person p={a} /></span>
              ))}
            </Field>
            <Field label="Home county">
              {firm.home_county || firm.home_state ? `${firm.home_county ? `${firm.home_county} County, ` : ''}${firm.home_state || ''}` : '—'}
            </Field>
            <Field label="Firm since">{day(firm.created_at)}</Field>
            <Field label="Firm plan">
              {status(firm.subscription_status)}
              {firm.billing_cycle ? ` · ${firm.billing_cycle === 'annual' ? 'Annual' : 'Monthly'}` : ''}
              {firm.billed_in_stripe ? ' · Stripe' : ''}
            </Field>
            <Field label="Users">{`${firm.seats_used} of ${firm.seats_paid ?? '—'} paid`}</Field>
            <Field label="States members pay for">{firm.plan_states.length ? firm.plan_states.join(', ') : 'Every state (firm plan)'}</Field>
            <Field label="Promo code">{firm.promo_code || '—'}</Field>
            <Field label="Logo">{firm.has_logo ? `Uploaded${firm.logo_updated_at ? ` ${day(firm.logo_updated_at)}` : ''}` : 'None'}</Field>
            <Field label="Name on reports">{firm.report_name || firm.name}</Field>
            <Field label="Products on file">{count(d.saved.firm_products)}</Field>
            <Field label="Firm came from">
              {[firm.signup_source, firm.signup_medium, firm.signup_campaign].filter(Boolean).join(' · ') || '—'}
            </Field>
          </div>

          <div className="border-t border-gg-gray-700 my-5" />
          <p className="text-sm font-medium text-gg-gray-400 mb-2">Team ({firm.members.length})</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="firm-members">
              <thead>
                <tr className="text-left text-gg-gray-400">
                  <th className="py-2 pr-4 font-medium">Name</th>
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 pr-4 font-medium">Email</th>
                  <th className="py-2 pr-4 font-medium">Phone</th>
                  <th className="py-2 pr-4 font-medium">Signed in</th>
                  <th className="py-2 pr-4 font-medium">Map It</th>
                  <th className="py-2 font-medium">Added</th>
                </tr>
              </thead>
              <tbody>
                {firm.members.map(m => (
                  <tr key={m.id} className={`border-t border-gg-gray-800 ${m.id === u.id ? 'text-white font-medium' : 'text-gg-gray-200'}`}>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {m.id === u.id ? `${m.name || m.email} (this person)` : <Person p={m} />}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{m.role}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{m.email}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{m.phone || '—'}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {!m.is_active ? <span className="text-red-400">Removed</span>
                        : m.has_signed_in ? `Yes, last ${day(m.last_login)}`
                        : m.invite_pending ? <span className="text-yellow-500">Invite sent, not used yet</span>
                        : <span className="text-yellow-500">Never</span>}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{m.map_it_on ? 'On' : '—'}</td>
                    <td className="py-2 whitespace-nowrap">{day(m.added_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2 mb-6">
        <div className="card" data-testid="user-saved-card">
          <h2 className="text-lg font-semibold text-white mb-4">Saved Work</h2>
          <div className="grid gap-4 grid-cols-2">
            <Field label="Watchlist">{count(d.saved.watchlist)}</Field>
            <Field label="Reports made">{count(d.saved.reports_made)}</Field>
            <Field label="Map It projects">{count(d.saved.map_projects)}</Field>
            <Field label="Saved reports">{count(d.saved.saved_reports)}</Field>
            <Field label="Saved ground">{count(d.saved.saved_ground)}</Field>
            <Field label="Saved pins">{count(d.saved.saved_pins)}</Field>
          </div>
        </div>
        <div className="card" data-testid="user-referral-card">
          <h2 className="text-lg font-semibold text-white mb-4">Referral</h2>
          <div className="grid gap-4 grid-cols-2">
            <Field label="Referred by"><Person p={d.referral.referred_by} /></Field>
            <Field label="Sales rep"><Person p={d.referral.sales_rep} /></Field>
            <Field label="Came from">{cameFrom || '—'}</Field>
            <Field label="Referral QR code">{d.referral.has_qr ? 'Yes' : 'No'}</Field>
            {d.referral.has_qr && <Field label="People they referred">{count(d.referral.people_referred)}</Field>}
          </div>
        </div>
      </div>
    </>
  )
}
