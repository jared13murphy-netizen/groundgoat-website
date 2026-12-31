'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState, useEffect } from 'react'
import { Menu, X, LogOut, User, MapPin, Smartphone } from 'lucide-react'
import GoToSandboxButton, { isGroundGoatStaff } from '@/components/GoToSandboxButton'
import { useRouter, usePathname } from 'next/navigation'
import { isAllowedForExplore, isAppOnlySubscriber, isNationwidePlan } from '@/lib/stateAccess'
import { safeStorage } from '@/lib/safeStorage'
import { clearResume } from '@/lib/signupResume'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const APP_STORE_URL = 'https://apps.apple.com/us/app/ground-goat/id6753321116'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.groundgoat.app'

// Basic is app-only (owner 10/5): tell the subscriber where their data
// is and keep the download one tap away (owner 11/9).
function AppOnlyNote({ nationwide }: { nationwide: boolean }) {
  return (
    <div className="rounded-lg border border-gg-pink/40 bg-gg-pink/10 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-white">
        <Smartphone size={16} />
        Your Basic plan is in the app
      </p>
      <p className="mt-1 text-xs text-gg-gray-300">
        Auctions, sale results and alerts for {nationwide ? 'every state' : 'your state'} are in the Ground Goat app.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary text-center text-sm py-2">
          Download on the App Store
        </a>
        <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary text-center text-sm py-2">
          Get it on Google Play
        </a>
      </div>
    </div>
  )
}

export default function Navigation() {
  const router = useRouter()
  const pathname = usePathname()
  const [isScrolled, setIsScrolled] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [user, setUser] = useState<any>(null)
  const [showUserMenu, setShowUserMenu] = useState(false)
  // WHO TO ASK WHEN YOU ARE STUCK.
  // A firm member whose invite went to a mistyped address has no way to find
  // out whose account it is or who can fix it — /api/firms/team is admin-only,
  // so the person with the problem is exactly the person who cannot look. One
  // Bank Fortress member spent eight days trying to sign himself up instead.
  const [firmContact, setFirmContact] = useState<any>(null)

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20)
    }
    window.addEventListener('scroll', handleScroll)
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    const checkAuth = () => {
      const token = safeStorage.get('auth_token')
      const cachedUser = safeStorage.get('user')
      
      if (cachedUser) {
        setUser(JSON.parse(cachedUser))
      } else {
        setUser(null)
      }
      
      if (token) {
        // Verify token is still valid
        fetchUser(token)
      }
    }
    
    // Check on mount
    checkAuth()
    
    // Listen for storage changes (login/logout in other tabs)
    window.addEventListener('storage', checkAuth)
    
    // Re-check every time the component is focused
    window.addEventListener('focus', checkAuth)
    
    return () => {
      window.removeEventListener('storage', checkAuth)
      window.removeEventListener('focus', checkAuth)
    }
  }, [pathname])

  const fetchUser = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      
      if (response.ok) {
        const userData = await response.json()
        setUser(userData)
        safeStorage.set('user', JSON.stringify(userData))
      } else {
        // Token invalid, clear auth
        handleLogout()
      }
    } catch (err) {
      // Network error, keep cached user
    }
  }

  // Sign Out pressed. (handleLogout also runs by itself when an old session
  // is refused, which must not lose a sign-up in progress.)
  const handleSignOut = () => {
    clearResume()
    handleLogout()
  }

  const handleLogout = () => {
    safeStorage.remove('auth_token')
    safeStorage.remove('refresh_token')
    safeStorage.remove('user')
    setUser(null)
    setShowUserMenu(false)
    router.push('/')
  }

  useEffect(() => {
    const inFirm = user?.account_type === 'firm_admin' || user?.account_type === 'firm_user'
    if (!inFirm) { setFirmContact(null); return }
    const token = safeStorage.get('auth_token')
    if (!token) return
    fetch(`${API_URL}/api/firms/admin-contact`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setFirmContact(d))
      .catch(() => setFirmContact(null))
  }, [user?.account_type])

  const isAdmin = user?.account_type === 'groundgoat_admin' || user?.account_type === 'groundgoat_sales'
  // Same gate /access and /go use: the four staff/firm roles, or
  // an individual with a Premium subscription (allowed_states from
  // /api/auth/me). Before 2026-10-22 this listed the roles only, so a
  // Premium user never saw a Map link anywhere on the site.
  const canViewMap = isAllowedForExplore(user)
  const appOnly = isAppOnlySubscriber(user)

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
      isScrolled ? 'bg-black backdrop-blur-lg border-b border-gg-gray-800' : 'bg-black'
    }`}>
      <div className="max-w-7xl mx-auto px-6 py-4">
        <div className="flex items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-3 group">
            <Image
              src="/logo.png"
              alt="Ground Goat"
              width={240}
              height={80}
              className="h-16 w-auto"
              priority
            />
          </Link>

          {/* Desktop Navigation - All Right Aligned */}
          <div className="hidden md:flex items-center gap-8">
            <Link href="/#features" className="text-gg-gray-300 hover:text-white transition-colors font-medium">
              Features
            </Link>
            <Link href="/#pricing" className="text-gg-gray-300 hover:text-white transition-colors font-medium">
              Pricing
            </Link>
            <Link href="/contact" className="text-gg-gray-300 hover:text-white transition-colors font-medium">
              Contact
            </Link>
            
            {user ? (
              <>
                {canViewMap && (
                  <Link
                    href="/access"
                    className="text-gg-gray-300 hover:text-white transition-colors font-medium"
                  >
                    Map
                  </Link>
                )}
                {isAdmin && (
                  <Link
                    href="/admin/dashboard"
                    className="text-gg-gray-300 hover:text-white transition-colors font-medium"
                  >
                    Dashboard
                  </Link>
                )}
                <div className="relative">
                  <button
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    className="flex items-center gap-2 text-white font-medium hover:text-gg-pink transition-colors"
                  >
                    <div className="w-8 h-8 bg-gradient-to-br from-gg-pink to-gg-pink-dark rounded-full flex items-center justify-center">
                      <span className="text-sm font-bold text-black">
                        {user.first_name?.[0]}{user.last_name?.[0]}
                      </span>
                    </div>
                    <span>Hi, {user.first_name}</span>
                  </button>
                  
                  {showUserMenu && (
                    <div className="absolute right-0 top-full mt-2 w-64 bg-gg-gray-800 border border-gg-gray-700 rounded-lg shadow-xl py-2 z-50">
                      <Link
                        href="/account"
                        className="flex items-center gap-2 px-4 py-2 text-gg-gray-300 hover:bg-gg-gray-700 hover:text-white"
                        onClick={() => setShowUserMenu(false)}
                      >
                        <User size={16} />
                        Account
                      </Link>
                      {appOnly && (
                        <div className="px-4 py-2">
                          <AppOnlyNote nationwide={isNationwidePlan(user)} />
                        </div>
                      )}
                      {/* Your firm's admin, for anyone in a firm. Shown to the
                          admin too — as "you are the admin" — so nobody is told
                          to email themselves. */}
                      {firmContact?.admin && !firmContact.is_admin && (
                        <div className="border-t border-gg-gray-700 mt-2 pt-2 px-4 pb-1">
                          <p className="text-[11px] uppercase tracking-wide text-gg-gray-500 mb-1">
                            {firmContact.firm_name ? `${firmContact.firm_name} admin` : 'Your firm admin'}
                          </p>
                          <p className="text-sm text-white leading-tight">
                            {firmContact.admin.first_name} {firmContact.admin.last_name}
                          </p>
                          <a
                            href={`mailto:${firmContact.admin.email}`}
                            className="text-sm text-gg-pink hover:underline break-all"
                          >
                            {firmContact.admin.email}
                          </a>
                          <p className="text-[11px] text-gg-gray-500 mt-1">
                            Contact them to change your email or seat.
                          </p>
                        </div>
                      )}
                      {firmContact?.is_admin && (
                        <div className="border-t border-gg-gray-700 mt-2 pt-2 px-4 pb-1">
                          <p className="text-[11px] text-gg-gray-500">
                            You are the admin for{' '}
                            {firmContact.firm_name || 'your firm'}.
                          </p>
                        </div>
                      )}
                      {isGroundGoatStaff(user) && (
                        <div className="border-t border-gg-gray-700 mt-2 pt-2">
                          <GoToSandboxButton />
                        </div>
                      )}
                      <button
                        onClick={handleSignOut}
                        className="flex items-center gap-2 px-4 py-2 text-red-400 hover:bg-gg-gray-700 w-full text-left border-t border-gg-gray-700 mt-2 pt-2"
                      >
                        <LogOut size={16} />
                        Sign Out
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <Link 
                  href="/signin" 
                  className="text-white font-medium hover:text-gg-pink transition-colors"
                >
                  Sign In
                </Link>
                <Link 
                  href="/signup" 
                  className="btn-primary"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>

          {/* Mobile Menu Button */}
          <button 
            className="md:hidden text-white p-2"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          >
            {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>

        {/* Mobile Menu */}
        {isMobileMenuOpen && (
          <div className="md:hidden absolute top-full left-0 right-0 bg-gg-gray-900 border-b border-gg-gray-800 py-6 px-6">
            <div className="flex flex-col gap-4">
              <Link 
                href="/#features" 
                className="text-gg-gray-300 hover:text-white transition-colors font-medium py-2"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                Features
              </Link>
              <Link 
                href="/#pricing" 
                className="text-gg-gray-300 hover:text-white transition-colors font-medium py-2"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                Pricing
              </Link>
              <Link 
                href="/contact" 
                className="text-gg-gray-300 hover:text-white transition-colors font-medium py-2"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                Contact
              </Link>
              <hr className="border-gg-gray-700 my-2" />
              
              {user ? (
                <>
                  <div className="flex items-center gap-3 py-2">
                    <div className="w-10 h-10 bg-gradient-to-br from-gg-pink to-gg-pink-dark rounded-full flex items-center justify-center">
                      <span className="text-sm font-bold text-black">
                        {user.first_name?.[0]}{user.last_name?.[0]}
                      </span>
                    </div>
                    <div>
                      <p className="font-medium text-white">{user.first_name} {user.last_name}</p>
                      <p className="text-sm text-gg-gray-400">{user.email}</p>
                    </div>
                  </div>
                  {appOnly && <AppOnlyNote nationwide={isNationwidePlan(user)} />}
                  {canViewMap && (
                    <Link
                      href="/access"
                      className="text-white font-medium py-2 flex items-center gap-2"
                      onClick={() => setIsMobileMenuOpen(false)}
                    >
                      <MapPin size={18} />
                      Map
                    </Link>
                  )}
                  <Link
                    href="/account"
                    className="text-white font-medium py-2 flex items-center gap-2"
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    <User size={18} />
                    Account
                  </Link>
                  {isAdmin && (
                    <Link
                      href="/admin/dashboard"
                      className="text-white font-medium py-2"
                      onClick={() => setIsMobileMenuOpen(false)}
                    >
                      Dashboard
                    </Link>
                  )}
                  <button
                    onClick={() => {
                      setIsMobileMenuOpen(false)
                      handleSignOut()
                    }}
                    className="text-red-400 font-medium py-2 text-left"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <Link 
                    href="/signin" 
                    className="text-white font-medium py-2"
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    Sign In
                  </Link>
                  <Link 
                    href="/signup" 
                    className="btn-primary text-center"
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    Get Started
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      {/* The report bar docks here, under the header (ReportJobsIndicator). */}
      <div id="gg-report-slot" />
    </nav>
  )
}
