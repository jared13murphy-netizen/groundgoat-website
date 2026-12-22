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
      {/* Keyboard users skip the menu (WCAG 2.4.1). Hidden until it has
          focus, so nothing changes on screen for anyone else. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[10000] focus:bg-gg-pink focus:text-gg-black focus:font-semibold focus:px-4 focus:py-2 focus:rounded-lg"
      >
        Skip to main content
      </a>
      <Navigation />
      <main id="main-content" tabIndex={-1} className="flex-grow focus:outline-none">
        {children}
      </main>
      <Footer />
    </>
  )
}