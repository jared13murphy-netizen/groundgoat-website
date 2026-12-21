// Sign-up funnel events (12/20, backend CONTRACT §1-2). Owner rule: never ask
// a person why they did not subscribe; the server log must show where each
// one stopped. Fire-and-forget: never awaited by a screen, never throws,
// never retried. Import-free so node can test it directly.

export const FUNNEL_EVENTS = [
  'plan_screen_viewed',
  'plans_load_failed',
  'subscribe_tapped',
  'stripe_redirect_started',
  'signin_sent_to_plan_step',
  // A landing page's "Schedule a demo" link (12/21); detail = the page.
  'demo_link_clicked',
  // The sign-up code screen (12/21).
  'code_screen_shown',
  'code_screen_resumed',
  'code_resend_tapped',
  'code_entered_wrong',
  'code_screen_left',
] as const
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number]

// What the server accepts from someone with no account yet (a website
// sign-up reaches the plan step before the account is made).
const ANON_EVENTS: readonly string[] = ['plan_screen_viewed', 'plans_load_failed', 'subscribe_tapped', 'demo_link_clicked',
  'code_screen_shown', 'code_screen_resumed', 'code_resend_tapped', 'code_entered_wrong', 'code_screen_left']

export interface FunnelOpts {
  detail?: string | null
  /** Signed-in session token; read from localStorage when left out. */
  token?: string | null
  /** A new sign-up's verified email + the token /api/auth/verify-code gave. */
  email?: string | null
  verificationToken?: string | null
  /** The code screen's resume token (send-code gave it to this browser). */
  resumeToken?: string | null
}

/** The request to send, or null when nothing should be sent. Pure. */
export function funnelRequest(apiUrl: string, event: string, opts: FunnelOpts = {}):
  { url: string; init: { method: 'POST'; headers: Record<string, string>; body: string; keepalive: true } } | null {
  if (!(FUNNEL_EVENTS as readonly string[]).includes(event)) return null
  const detail = typeof opts.detail === 'string' && opts.detail.trim() ? opts.detail.trim().slice(0, 300) : undefined
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`
    return { url: `${apiUrl}/api/signup-events`,
      init: { method: 'POST', headers, body: JSON.stringify({ event, platform: 'web', detail }), keepalive: true } }
  }
  if (!ANON_EVENTS.includes(event)) return null
  const body: Record<string, unknown> = { event, platform: 'web', detail }
  if (opts.email && opts.verificationToken) {
    body.email = opts.email.trim().toLowerCase()
    body.verification_token = opts.verificationToken
  } else if (opts.email && opts.resumeToken) {
    body.email = opts.email.trim().toLowerCase()
    body.resume_token = opts.resumeToken
  }
  return { url: `${apiUrl}/api/signup-events/anon`,
    init: { method: 'POST', headers, body: JSON.stringify(body), keepalive: true } }
}

/** Send one funnel event. Never blocks, never throws. */
export function funnelEvent(apiUrl: string, event: FunnelEvent, opts: FunnelOpts = {}): void {
  try {
    let token = opts.token
    if (token === undefined && typeof window !== 'undefined') {
      try { token = window.localStorage.getItem('auth_token') } catch { token = null }
    }
    const req = funnelRequest(apiUrl, event, { ...opts, token })
    if (!req || typeof fetch !== 'function') return
    fetch(req.url, req.init).catch(() => {})
  } catch {
    // never let the funnel log break a page
  }
}
