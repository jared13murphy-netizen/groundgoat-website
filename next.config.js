// Browser safety headers (security plan, 12/10). Every page and API route
// gets them. The Content-Security-Policy is REPORT-ONLY: the browser only
// logs what the policy would have blocked (in the console), it never blocks
// or slows anything. Once the console stays quiet on every page, the same
// policy can be switched to enforcing. X-Frame-Options is SAMEORIGIN, not
// DENY: the site frames its own pages (/3d-terrain -> /api/3d-viewer), and
// nothing on another origin frames the site (the app opens it full-screen in
// a WebView, the browser extension only calls the API).
function origin(url) {
  try { return url ? new URL(url).origin : null } catch { return null }
}
const apiOrigins = [
  process.env.NEXT_PUBLIC_API_URL,
  'https://api.groundgoat.com',
  'https://sandbox-api.groundgoat.com',
  'https://practical-serenity-production.up.railway.app',
].map(origin).filter(Boolean)
const connectOrigins = [
  ...apiOrigins,
  ...apiOrigins.map((o) => o.replace(/^http/, 'ws')),
  origin(process.env.NEXT_PUBLIC_TILES_URL),
  'https://tiles.groundgoat.com',
  'https://ground-goat-tiles-production.up.railway.app',
  origin(process.env.NEXT_PUBLIC_SCRAPER_URL),
  'https://ground-goat-scraper-production.up.railway.app',
  // map imagery, labels, glyphs, terrain, county lines
  'https://*.arcgisonline.com',
  'https://*.arcgis.com',
  'https://tiles.openfreemap.org',
  'https://fonts.openmaptiles.org',
  'https://cartodb-basemaps-a.global.ssl.fastly.net',
  'https://s3.amazonaws.com',
  'https://tigerweb.geo.census.gov',
  'https://d2bkrll2m6lapl.cloudfront.net',
  'https://ipapi.co',
  // Google Tag Manager / Ads / Analytics, Meta and TikTok pixels, Stripe
  'https://*.google.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://*.googletagmanager.com',
  'https://*.doubleclick.net',
  'https://www.googleadservices.com',
  'https://*.facebook.com',
  'https://connect.facebook.net',
  // the Conversions API gateway set on our Meta pixel (named in Meta's own
  // signals/config/3595310273970927); exactly this host, never a wildcard
  'https://7r-3c0d146726ae4cb698a4c85f7b2ff5f9.ecs.us-west-2.on.aws',
  'https://analytics.tiktok.com',
  'https://api.stripe.com',
].filter(Boolean)
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://*.googletagmanager.com https://*.google.com https://*.google-analytics.com https://*.doubleclick.net https://www.googleadservices.com https://connect.facebook.net https://analytics.tiktok.com https://js.stripe.com https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  // listing photos come from every auction site (same as images.remotePatterns)
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  `connect-src 'self' ${[...new Set(connectOrigins)].join(' ')}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-src 'self' https://*.googletagmanager.com https://*.doubleclick.net https://*.google.com https://*.facebook.com https://js.stripe.com https://*.stripe.com",
  "frame-ancestors 'self'",
  "form-action 'self' https://*.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ')
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=(), usb=()' },
  { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  // The stand-alone /listings pages are retired (owner 11/30): listings and
  // results live on the Explore Map (/access). Old links (emails, app shares,
  // bookmarks) keep working by landing on the map. /access itself sends
  // signed-out visitors through sign-in and Basic State users to /account.
  // Temporary (307) so nothing is cached for good. Query strings carry over.
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Their address carries a secret: the next page must not see it as its
      // referrer. Same list as SECRET_PAGES in src/lib/internalVisitor.ts.
      ...['/auth/magic-link', '/reset-password', '/verify', '/unsubscribe', '/updates/confirm', '/updates/unsubscribe',
        '/feedback/cancel', '/3d-terrain'].map((source) => ({ source, headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }] })),
    ]
  },
  async redirects() {
    return [
      // One URL per plan page (owner 12/17 evening): /premium and /basic are
      // the pages; the old -state URLs (social media links, ads, bookmarks)
      // redirect there and keep their query string (?cycle=...).
      { source: '/premium-state', destination: '/premium', permanent: true },
      { source: '/basic-state', destination: '/basic', permanent: true },
      { source: '/listings', destination: '/access', permanent: false },
      { source: '/listings/report', destination: '/access', permanent: false },
      // Comp links carried the subject tract as ?tractId= -> comp mode on the map.
      {
        source: '/listings/:id/comparables/:rest*',
        has: [{ type: 'query', key: 'tractId', value: '(?<tractId>[^&]+)' }],
        destination: '/access?comparablesTractId=:tractId',
        permanent: false,
      },
      { source: '/listings/:id/comparables/:rest*', destination: '/access?listing=:id', permanent: false },
      { source: '/listings/:id/:rest*', destination: '/access?listing=:id', permanent: false },
    ]
  },
}

module.exports = nextConfig
