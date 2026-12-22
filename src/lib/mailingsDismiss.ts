// Mailings (owner 12/22): a quote the person cancelled or closed must never
// open again. Cancel, Close, a tap outside and leaving the page all tell the
// server the list is dismissed (so it is the same on every device and no
// "your list is ready" email goes out for it). Fire-and-forget: a failing
// network never blocks closing the panel.

type Dismissable = { id?: string | null; status?: string; dismissed?: boolean } | null | undefined

export function dismissPath(id: string): string {
  return `/api/mailings/${encodeURIComponent(id)}/dismiss`
}

// The id to dismiss: a list that was not bought and is not being paid.
export function dismissIdFor(order: Dismissable): string | null {
  if (!order || !order.id) return null
  if (order.status === 'paid' || order.status === 'paying') return null
  return order.id
}

// The server says this list was cancelled or closed: show nothing.
export function isDismissed(order: Dismissable): boolean {
  return !!order && order.dismissed === true && order.status !== 'paid' && order.status !== 'paying'
}

// Lists closed in this page, so a stale ?mailing= in the address bar cannot
// open one again before the server answers.
const closedHere = new Set<string>()
export function markClosed(id: string): void { closedHere.add(id) }
export function wasClosed(id: string | null | undefined): boolean { return !!id && closedHere.has(id) }
export function forgetClosed(id: string): void { closedHere.delete(id) }

export function sendDismiss(
  post: (url: string, init: RequestInit) => Promise<unknown>,
  apiUrl: string,
  id: string,
): void {
  markClosed(id)
  try {
    Promise.resolve(post(`${apiUrl}${dismissPath(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,       // still sent while the page is being left
    })).catch(() => {})
  } catch { /* never block closing */ }
}
