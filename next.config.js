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
  async redirects() {
    return [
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
