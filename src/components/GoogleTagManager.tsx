/**
 * Google Tag Manager container GTM-M6FXC226 (TEDDYco Media, 11/19).
 *
 * These are Google's OFFICIAL install snippets, unchanged except for JSX
 * syntax and a call when the script has loaded: the <script> goes as high in <head> as possible, the <noscript>
 * iframe (GoogleTagManagerNoScript.tsx) immediately after the opening <body>.
 * (The snippet in the agency email loaded gtm.js and then set up gtag('js') — a mix of two install
 * methods; Ads/GA4 tags belong inside the container instead.)
 *
 * Server-rendered, and not rendered at all on the sandbox build. Staff
 * browsers skip it (the check wraps the snippet; noscript visitors can't be
 * identified and have no JS for conversions anyway).
 * See src/lib/googleTags.ts for the events the container listens for.
 */

import { GOOGLE_TAGS_ENABLED } from '@/lib/googleTags'
import { GTM_HEAD_SNIPPET } from '@/lib/gtmSnippet'

export function GoogleTagManagerHead() {
  if (!GOOGLE_TAGS_ENABLED) return null
  return <script id="gtm-head" dangerouslySetInnerHTML={{ __html: GTM_HEAD_SNIPPET }} />
}
