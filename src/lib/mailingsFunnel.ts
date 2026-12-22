// Mailings funnel (12/21): where buyers stop. The server records each call
// in its per-person activity table, so these only need to reach it.
// Fire-and-forget: an older server's 404 or a network error is ignored and
// never touches the panel.

export type SeenKind = 'screen-opened' | 'buy-shown'

export function seenPath(kind: SeenKind): string {
  return `/api/mailings/${kind}`
}

// The priced Buy / "Get my list" button is on screen for this order.
export function buyShownFor(order: { id?: string | null; status?: string; address_count?: number | null } | null): string | null {
  if (!order || !order.id || order.status !== 'quoted' || !((order.address_count || 0) > 0)) return null
  return order.id
}

export function sendSeen(
  post: (url: string, init: RequestInit) => Promise<unknown>,
  apiUrl: string,
  kind: SeenKind,
  body: Record<string, unknown> = {},
): void {
  try {
    Promise.resolve(post(`${apiUrl}${seenPath(kind)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })).catch(() => {})
  } catch { /* never block the panel */ }
}
