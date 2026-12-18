import type { Metadata } from 'next'
import ShortLinkRedirect from '@/components/ShortLinkRedirect'

// Campaign short link shown in the promo videos (owner 12/18). Not a page of
// its own: it forwards to the landing page with the campaign's utm tags.
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default function Page() {
  return <ShortLinkRedirect />
}
