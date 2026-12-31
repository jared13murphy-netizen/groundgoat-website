'use client'

import useSlide from '@/lib/useSlide'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { usePanelInsets, navNeedsCompact, navFits, navTightOrOver, NAV_OVER_ATTR } from '@/lib/useRightPanelInset'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Map, Calendar, Building2, BarChart3, LogOut, User, Users, Settings, Filter, Bookmark, UserCircle, Wrench, Search, PlayCircle, Mail } from 'lucide-react'
import GoToSandboxButton, { isGroundGoatStaff } from '@/components/GoToSandboxButton'
import { SHOW_PRIVATE_TREATY } from '@/lib/featureFlags'
import FilterCountBadge from '@/components/FilterCountBadge'
import { safeStorage } from '@/lib/safeStorage'
import { clearResume } from '@/lib/signupResume'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

type TabType = 'map' | 'auctions' | 'private_treaty' | 'results'

interface PortalNavBarProps {
  activeTab: TabType
  /** Mailings (owner 12/4): presence shows the pink Mailings button. */
  onMailingsToggle?: () => void
  mailingsActive?: boolean
  onTabChange: (tab: TabType) => void
  onFilterToggle: () => void
  filterOpen: boolean
  filterCount?: number
  onAnalyticsToggle?: () => void
  analyticsOpen?: boolean
  onWatchlistToggle?: () => void
  watchlistOpen?: boolean
  watchlistCount?: number
  /** Goat Search nav item (owner ruling 2026-09-08: moved out of its own
      floating bottom-center pill — that pill's COLLAPSED state no longer
      renders on the map at all, see MapChatPanel.tsx — immediately left
      of Utilities). Presence-gated: undefined hides the button, same
      idiom as onWatchlistToggle above. The box it opens still appears
      bottom-center on the map once open. */
  onGoatSearchToggle?: () => void
  /** Utilities nav item (owner ruling 2026-09-08: moved from a floating
      map button to sit immediately right of Watchlist in this pill).
      The panel it opens lives inside ExploreMap — this is just the
      toggle + the active-state ExploreMap reports back for styling. */
  onUtilitiesToggle?: () => void
  utilitiesActive?: boolean
  user: {
    first_name: string
    last_name: string
    account_type: string
    email?: string
  }
}

const NAV_BAND = [0, 64] as const

export default function PortalNavBar({ activeTab, onTabChange, onFilterToggle, filterOpen, filterCount = 0, onAnalyticsToggle, analyticsOpen, onWatchlistToggle, watchlistOpen, watchlistCount = 0, onGoatSearchToggle, onMailingsToggle, mailingsActive = false, onUtilitiesToggle, utilitiesActive = false, user }: PortalNavBarProps) {
  const router = useRouter()
  const [showUserMenu, setShowUserMenu] = useState(false)
  const menuSlide = useSlide(showUserMenu, 180)
  const menuRef = useRef<HTMLDivElement>(null)

  const isAdmin = user.account_type === 'groundgoat_admin' || user.account_type === 'groundgoat_sales'
  const isFirmAdmin = user.account_type === 'firm_admin'
  const initials = (user.first_name?.[0] || '') + (user.last_name?.[0] || '')

  // WHO TO ASK WHEN YOU ARE STUCK.
  // A firm member whose invite went to a mistyped address has no way to find
  // out whose account it is or who can fix it — /api/firms/team is admin-only,
  // so the person with the problem is exactly the person who cannot look. One
  // Bank Fortress member spent eight days trying to sign himself up instead.
  const [firmContact, setFirmContact] = useState<any>(null)
  useEffect(() => {
    const inFirm = user.account_type === 'firm_admin' || user.account_type === 'firm_user'
    if (!inFirm) return
    const token = safeStorage.get('auth_token')
    if (!token) return
    fetch(`${API_URL}/api/firms/admin-contact`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => (r.ok ? r.json() : null))
      .then(setFirmContact)
      .catch(() => setFirmContact(null))
  }, [user.account_type])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSignOut = () => {
    clearResume()
    safeStorage.remove('auth_token')
    safeStorage.remove('refresh_token')
    safeStorage.remove('user')
    router.push('/signin')
  }

  const tabs: { key: TabType; label: string; icon: React.ReactNode }[] = [
    { key: 'map', label: 'Map', icon: <Map size={15} /> },
    { key: 'auctions', label: 'Auctions', icon: <Calendar size={15} /> },
    // PT hidden 2026-07-20, reversible
    ...(SHOW_PRIVATE_TREATY ? [{ key: 'private_treaty' as TabType, label: 'Private Treaty', icon: <Building2 size={15} /> }] : []),
    { key: 'results', label: 'Results', icon: <BarChart3 size={15} /> },
  ]

  // Only panels that reach the bar's own strip (top 16 + ~44 px) move it.
  const panelInsets = usePanelInsets(NAV_BAND)
  const navBarRef = useRef<HTMLDivElement>(null)
  const navFullWidth = useRef(0)
  const navIconsWidth = useRef(0)
  const [navCompact, setNavCompact] = useState(false)
  const [navTight, setNavTight] = useState(false)
  const [navOver, setNavOver] = useState(false)
  const [navFree, setNavFree] = useState(false)
  useLayoutEffect(() => {
    const el = navBarRef.current
    if (!el) return
    if (!navCompact) navFullWidth.current = el.offsetWidth
    const want = navNeedsCompact(navFullWidth.current, panelInsets)
    if (want !== navCompact) { setNavCompact(want); return }
    if (want && !navTight) navIconsWidth.current = el.offsetWidth
    // 12/24: on a 1024-1280 px window the icons-only bar still did not fit
    // between a list panel and Filters/the user pill, so it centred on the
    // window and the panels covered up to 6 buttons. Desktop only (phones
    // unchanged): the buttons draw closer together first; if even that does
    // not fit, the bar sits above the panels just right of the left panel.
    const tight = navTightOrOver(want ? navIconsWidth.current : 0, panelInsets)
    if (tight !== navTight) { setNavTight(tight); return }
    const over = tight && !navFits(el.offsetWidth, panelInsets)
    if (over !== navOver) setNavOver(over)
    // Icons only and still wider than the space left (a phone): never off
    // the screen.
    const free = want && !tight && !navFits(el.offsetWidth, panelInsets)
    if (free !== navFree) setNavFree(free)
  })
  // The buttons' padding changes over a moment (transition-all): measure again
  // once the bar has its new width, or a half-way width would decide.
  const [, measureAgain] = useState(0)
  useEffect(() => {
    if (!navBarRef.current) return
    const ro = new ResizeObserver(() => measureAgain(n => n + 1))
    ro.observe(navBarRef.current)
    return () => ro.disconnect()
  }, [])
  // While the bar lies over the panels, the right ones start below it.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(NAV_OVER_ATTR, navOver)
    return () => document.documentElement.removeAttribute(NAV_OVER_ATTR)
  }, [navOver])

  return (
    <>
    {/* pointer-events-none on the full-width container so clicks pass
        through to slide-out panels behind it (e.g. the close-X on the
        comp report panel sits at y~32-60, exactly where this fixed bar
        was intercepting). Children below re-enable pointer events on
        their own pill / menu surfaces so the nav stays clickable. */}
    {/* [transform:translateZ(0)] (here and on the user menu): iPad's browser
        engine sometimes fails to draw a blurred bar that floats over the
        map until something else redraws (Cody Holst 12/7: the menu vanished
        until he zoomed). Its own layer keeps it painted. */}
    {/* Centred in the space the docked side panels leave, labels dropped
        when the full bar would not fit there (owner 12/23: an open Filters
        panel covered the Mailings button; nothing may cover a button). */}
    <div className={`fixed top-[calc(1rem+var(--report-bar-h,0px))] left-0 right-0 ${navOver ? 'z-[700] justify-start' : 'z-[500] justify-center'} flex items-center pointer-events-none [transform:translateZ(0)]`}
         data-nav-compact={navCompact ? 'true' : undefined}
         style={navFree ? undefined : navOver ? { left: panelInsets.left + 8, right: 0 } : { left: panelInsets.left, right: panelInsets.right }}>
      {/* Centered Nav Bar */}
      <div ref={navBarRef} data-gg-map-control="" data-nav-tight={navTight ? 'true' : undefined}
        className="[&[data-nav-tight]]:px-2 [&[data-nav-tight]_nav>button]:px-1.5 bg-black/80 backdrop-blur-xl rounded-2xl px-3 py-2 flex items-center gap-1 border border-white/25 shadow-[0_8px_32px_rgba(0,0,0,0.6)] pointer-events-auto">
        <nav className="flex items-center gap-1">
          {tabs.map(tab => (
            <button
              key={tab.key}
              onClick={() => onTabChange(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 ${
                activeTab === tab.key
                  ? 'btn-fill-pink'
                  : 'border-transparent text-white/60 hover:text-white hover:bg-white/5'
              }`}
            >
              {tab.icon}
              <span className="hidden md:inline gg-nav-label">{tab.label}</span>
            </button>
          ))}

          <div className="h-5 w-px bg-white/10 mx-1" />

          {/* Filter button — subtle glow, bright white */}
          <button
            onClick={onFilterToggle}
            className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 ${
              filterOpen
                ? 'btn-fill-pink shadow-[0_0_12px_rgba(233,30,140,0.4)]'
                : 'border-transparent text-white font-bold hover:bg-white/5 shadow-[0_0_8px_rgba(233,30,140,0.25)]'
            }`}
          >
            <Filter size={14} className={filterOpen ? undefined : 'text-gg-pink'} />
            <span className="hidden md:inline gg-nav-label">Filters</span>
            <FilterCountBadge count={filterCount} onPink={filterOpen} />
          </button>

          {/* Watchlist button */}
          {onWatchlistToggle && (
            <button
              onClick={onWatchlistToggle}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 relative ${
                watchlistOpen
                  ? 'btn-fill-pink'
                  : 'border-transparent text-white/60 hover:text-white hover:bg-white/5'
              }`}
            >
              <Bookmark size={14} />
              <span className="hidden md:inline gg-nav-label">Watchlist</span>
              {watchlistCount > 0 && (
                <span className={`absolute -top-1.5 right-0.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center ${watchlistOpen ? 'bg-black text-white' : 'bg-gg-pink text-gg-black'}`}
                  data-testid="watchlist-count">
                  {watchlistCount > 9 ? '9+' : watchlistCount}
                </span>
              )}
            </button>
          )}

          {/* Goat Search nav item (owner ruling 2026-09-08: moved out of
              its own floating bottom-center pill — that pill's COLLAPSED
              state no longer renders on the map at all, see the
              AnimatePresence gate around the morphing form in
              MapChatPanel.tsx. This item reuses that pill's exact
              pink→magenta gradient so it still stands out from its
              neutral siblings here; clicking it bumps the same
              openSignal the box already listens for.) */}
          {onGoatSearchToggle && (
            <button
              onClick={onGoatSearchToggle}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-all btn-fill-pink"
            >
              <Search size={14} />
              <span className="hidden md:inline gg-nav-label">Goat Search</span>
            </button>
          )}

          {/* Mailings (owner 12/4: "a button in the top menu since it's an
              additional source of revenue"; then "make the Mailings button
              look like the Filters button"). Same classes as Filters. */}
          {onMailingsToggle && (
            <button
              onClick={onMailingsToggle}
              data-testid="nav-mailings"
              className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 ${
                mailingsActive
                  ? 'btn-fill-pink shadow-[0_0_12px_rgba(233,30,140,0.4)]'
                  : 'border-transparent text-white font-bold hover:bg-white/5 shadow-[0_0_8px_rgba(233,30,140,0.25)]'
              }`}
            >
              <Mail size={14} className={mailingsActive ? undefined : 'text-gg-pink'} />
              <span className="hidden md:inline gg-nav-label">Mailings</span>
            </button>
          )}

          {/* Utilities button (owner ruling 2026-09-08: replaces the
              floating map-outline+wrench button that used to sit at
              bottom-left on the map — this is now the only trigger for
              that slide-out panel). Same icon: outline map glyph with a
              small solid wrench badge on its bottom-right corner. */}
          {onUtilitiesToggle && (
            <button
              onClick={onUtilitiesToggle}
              data-gg-utilities-trigger=""

              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 ${
                utilitiesActive
                  ? 'btn-fill-pink'
                  : 'border-transparent text-white/60 hover:text-white hover:bg-white/5'
              }`}
            >
              <span className="relative inline-flex" style={{ width: 15, height: 15 }}>
                <Map size={15} />
                <span
                  className="absolute flex items-center justify-center rounded-full"
                  style={{ bottom: -4, right: -4, width: 11, height: 11, background: '#111' }}
                >
                  <Wrench size={7} strokeWidth={2.5} color="#FFFFFF" />
                </span>
              </span>
              <span className="hidden md:inline gg-nav-label">My Maps</span>
            </button>
          )}

          {/* Analytics button REMOVED 2026-08-04 (owner): analytics reports
              are delivered through Goat Search now, so the separate panel is
              no longer offered. The onAnalyticsToggle/analyticsOpen props and
              the panel itself are left in place deliberately — nothing else
              renders them, and keeping them costs nothing while making this
              trivially reversible if the standalone view is ever wanted back. */}

        </nav>
      </div>

      </div>

      {/* User Menu — its OWN fixed layer at z-[15], deliberately BELOW the
          map's slide-out panels (parcel detail is z-index 19/20) so an open
          panel covers this pill instead of it floating over the panel's
          content (owner report 2026-08-17). It cannot simply take a lower
          z-index inside the bar above: that container is z-[500] and
          position:fixed, so it forms a stacking context its children can
          never paint out of. Hence a sibling layer.

          While the menu is OPEN it lifts above everything, because the
          map's DOM markers sit in the root stacking context (the map
          container is z-index:auto) with their own z-indexes up to
          ~1001 — so at z-15 the state pins painted straight through the
          open dropdown. Lifting only while open keeps the 2026-08-17
          behaviour intact: the closed pill still sits under the
          slide-out panels. */}
      {/* On a phone the icon bar takes the whole top row: the pill goes under it. */}
      <div
        data-gg-nav-avoid=""
        className={`fixed top-[calc(1rem+var(--report-bar-h,0px))] max-md:top-[calc(4.75rem+var(--report-bar-h,0px))] right-14 pointer-events-auto [transform:translateZ(0)] ${
          menuSlide.mounted ? 'z-[1100]' : 'z-[15]'
        }`}
        ref={menuRef}
      >
        <button
          onClick={() => setShowUserMenu(!showUserMenu)}
          className="flex items-center gap-2 backdrop-blur-xl rounded-full pl-1.5 pr-3 py-1.5 border transition btn-fill-gray"
        >
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-gg-pink to-gg-pink-dark flex items-center justify-center text-xs font-bold text-black">
            {initials}
          </div>
          <span className="text-xs">Hi, {user.first_name}</span>
        </button>

        {menuSlide.mounted && (
          <div className="absolute right-0 top-full mt-2 w-48 bg-gg-gray-900/95 backdrop-blur-xl rounded-xl border border-white/10 shadow-2xl overflow-hidden"
               style={{
                 // Owner 10/30: the menu drops down, it does not pop.
                 transformOrigin: 'top right',
                 transform: menuSlide.shown ? 'translateY(0) scaleY(1)' : 'translateY(-8px) scaleY(0.92)',
                 opacity: menuSlide.shown ? 1 : 0,
                 transition: 'transform 180ms ease, opacity 180ms ease',
               }}>
            <div className="px-4 py-3 border-b border-white/5">
              <div className="text-sm font-medium">{user.first_name} {user.last_name}</div>
              <div className="text-[10px] text-gg-gray-400 uppercase tracking-wider mt-0.5">
                {user.account_type.replace(/_/g, ' ')}
              </div>
            </div>
            <div className="py-1">
              <Link
                href="/account"
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-gg-gray-300 hover:bg-white/5 hover:text-white transition"
                onClick={() => setShowUserMenu(false)}
              >
                <UserCircle size={14} />
                Account
              </Link>
              <Link
                href="/account/profile"
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-gg-gray-300 hover:bg-white/5 hover:text-white transition"
                onClick={() => setShowUserMenu(false)}
              >
                <User size={14} />
                Profile
              </Link>
              {/* Owner 12/3: Tutorials (how-to videos). Only subscribers
                  reach this menu (it lives on /access), matching the page's
                  own subscribers-only gate. */}
              <Link
                href="/tutorials"
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-gg-gray-300 hover:bg-white/5 hover:text-white transition"
                onClick={() => setShowUserMenu(false)}
              >
                <PlayCircle size={14} />
                Tutorials
              </Link>
              {isFirmAdmin && (
                <Link
                  href="/account/team"
                  className="flex items-center gap-2.5 px-4 py-2 text-sm text-gg-gray-300 hover:bg-white/5 hover:text-white transition"
                  onClick={() => setShowUserMenu(false)}
                >
                  <Users size={14} />
                  Manage Team
                </Link>
              )}
              {isAdmin && (
                <Link
                  href="/admin/dashboard"
                  className="flex items-center gap-2.5 px-4 py-2 text-sm text-gg-gray-300 hover:bg-white/5 hover:text-white transition"
                  onClick={() => setShowUserMenu(false)}
                >
                  <Settings size={14} />
                  Admin Dashboard
                </Link>
              )}
              {/* Your firm's admin — the person who can change your email or
                  your seat. Not shown to the admin themselves. */}
              {firmContact?.admin && !firmContact.is_admin && (
                <div className="border-t border-white/10 mt-1 pt-2 px-4 pb-2">
                  <p className="text-[10px] uppercase tracking-wide text-gg-gray-500 mb-1">
                    {firmContact.firm_name ? `${firmContact.firm_name} admin` : 'Your firm admin'}
                  </p>
                  <p className="text-sm text-white leading-tight">
                    {firmContact.admin.first_name} {firmContact.admin.last_name}
                  </p>
                  <a
                    href={`mailto:${firmContact.admin.email}`}
                    className="text-xs text-gg-pink hover:underline break-all"
                  >
                    {firmContact.admin.email}
                  </a>
                  <p className="text-[10px] text-gg-gray-500 mt-1">
                    Contact them to change your email or seat.
                  </p>
                </div>
              )}
              {isGroundGoatStaff(user) && (
                <div className="border-t border-white/10 mt-1 pt-2">
                  <GoToSandboxButton className="flex items-center gap-2.5 px-4 py-2 text-sm text-sky-400 hover:bg-white/5 w-full text-left transition disabled:opacity-60" />
                </div>
              )}
              <button
                onClick={handleSignOut}
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-red-400 hover:bg-white/5 w-full text-left transition border-t border-white/10 mt-1 pt-2"
              >
                <LogOut size={14} />
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
