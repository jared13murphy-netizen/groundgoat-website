'use client'

import { Suspense } from 'react'
import { usePathname } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import ScrollToTopOnNav from '@/components/ScrollToTopOnNav'
import { isShortLink } from '@/lib/campaignLinks'

export default function ConditionalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  // /admin/auction-companies carries no site branding at all (owner 12/7):
  // no header, no footer. It is due to move to its own website.
  // Campaign short links (/agents, /lenders) forward at once: no header or
  // footer flashing on the way through.
  const isPortal = pathname.startsWith('/access') || pathname.startsWith('/admin/auction-companies') || isShortLink(pathname)

  // Global scroll-to-top on route change. Wrapped in Suspense because
  // useSearchParams() inside ScrollToTopOnNav requires a Suspense
  // boundary in static-rendered routes.
  const scrollFix = (
    <Suspense fallback={null}>
      <ScrollToTopOnNav />
    </Suspense>
  )

  if (isPortal) {
    return <>{scrollFix}{children}</>
  }

  return (
    <>
      {scrollFix}
      <Navigation />
      <main className="flex-grow">
        {children}
      </main>
      <Footer />
    </>
  )
}