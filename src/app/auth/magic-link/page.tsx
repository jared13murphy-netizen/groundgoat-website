'use client'

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { safeRedirect } from '@/lib/safeRedirect'
import { rememberAppOrigin, appPlatform } from '@/lib/appOrigin'
import { magicLinkProblem } from '@/lib/magicLinkProblem'
import { clearResume, REFERRAL_KEY } from '@/lib/signupResume'
import { trackCompleteRegistration } from '@/lib/metaPixel'
import { trackGoogleSignUp } from '@/lib/googleTags'
import { safeStorage } from '@/lib/safeStorage'
import { keepTrying, linkHeaders, readOrAskAgain, STILL_CONNECTING } from '@/lib/keepTrying'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

// Tokens this page load has already tried to exchange. Module scope on
// purpose — see the comment at the guard below.
const ATTEMPTED = new Set<string>()

function MagicLinkContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const token = searchParams.get('token')
  // Same-site paths only (lib/safeRedirect): ?redirect=//evil.example once
  // sent a signed-in user off-site.
  const redirect = safeRedirect(searchParams.get('redirect'), '/account/areas')

  // Opened by the app (&app=android|ios, backend CONTRACT §3): remembered
  // for this tab so a checkout finished here offers the way back.
  const fromApp = appPlatform(searchParams.get('app'))
  // A sign-up's verify link from the code email (12/21).
  const signupLink = searchParams.get('k') === 'signup'
  useEffect(() => { rememberAppOrigin(fromApp) }, [fromApp])

  const [status, setStatus] = useState<'loading' | 'error'>('loading')
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    if (!token) {
      setStatus('error')
      setError('No token provided')
      return
    }
    // A magic-link token is single-use: the backend consumes it on the
    // first exchange. This page can MOUNT more than once for one visit
    // (Suspense boundary around useSearchParams, hydration, the
    // router.push below) — and a component-scoped ref resets on every
    // mount, so it cannot prevent the second call. ATTEMPTED lives at
    // module scope: it survives remounts for the life of the page load,
    // which is exactly the window in which a duplicate exchange happens.
    if (ATTEMPTED.has(token)) return
    ATTEMPTED.add(token)

    const exchangeToken = async () => {
      try {
        // No answer, or our server busy: asked again by itself until it
        // answers. If the first ask did get through, this page's next one
        // gets the same sign-in (linkHeaders; server: request_repeat.py).
        const response = await keepTrying(
          async (tries) => readOrAskAgain(await fetch(
            `${API_URL}/api/auth/exchange-magic-link?token=${encodeURIComponent(token)}`,
            { headers: linkHeaders(tries), signal: AbortSignal.timeout?.(20000) },
          )),
          { onWaiting: () => setWaiting(true) },
        )
        if (!response.ok) throw new Error(response.body?.detail || 'Invalid magic link')
        const data = response.body

        // The link made a new account (sign-up verify link): count the sign-up
        // here as the sign-up page does. Any sign-in forgets a sign-up left
        // half done in this browser.
        clearResume()
        // A finished sign-up (this link, or back from a firm's payment): the
        // next person on this browser is not its referrer's.
        if (data.new_account || /[?&]firm=true\b/.test(redirect)) safeStorage.remove(REFERRAL_KEY)
        if (data.new_account) {
          trackCompleteRegistration()
          trackGoogleSignUp()
        }

        // Store tokens (same pattern as signin page)
        safeStorage.set('auth_token', data.access_token)
        if (data.refresh_token) {
          safeStorage.set('refresh_token', data.refresh_token)
        }

        // Fetch user data
        const userResponse = await fetch(`${API_URL}/api/auth/me`, {
          headers: { 'Authorization': `Bearer ${data.access_token}` },
        })
        if (userResponse.ok) {
          const userData = await userResponse.json()
          safeStorage.set('user', JSON.stringify(userData))
        }

        // Redirect to target page
        router.push(redirect)
      } catch (err: unknown) {
        // NEVER show "Link Expired" over a session that actually exists.
        // If an earlier attempt (this page load or a refresh of the same
        // link) already exchanged the token and stored a session, the only
        // honest outcome is to continue — the user IS signed in, and the
        // error would be about a token that did its job.
        if (typeof window !== 'undefined' && safeStorage.get('auth_token')) {
          router.push(redirect)
          return
        }
        setStatus('error')
        setError(err instanceof Error ? err.message : 'Invalid magic link')
      }
    }

    exchangeToken()
  }, [token, redirect, router])

  if (status === 'error') {
    // 12/20: the old words told everyone to "generate a new one from the
    // app", which is wrong for a website sign-up or a reminder email. The
    // way forward that works for both: sign in (a person with no plan is
    // taken on to the plan step), then back to where the link was going.
    const problem = magicLinkProblem(error, !!fromApp, signupLink)
    const signInHref = `/signin?redirect=${encodeURIComponent(redirect)}`
    return (
      <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center">
          <div className="bg-[#16213e] rounded-2xl p-8 border border-white/10">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-500/20 flex items-center justify-center">
              <svg className="w-8 h-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-white mb-2">{problem.title}</h1>
            <p className="text-gray-400 mb-6">{problem.body}</p>
            {problem.toSignup ? (
              <Link
                href="/signup"
                className="inline-block px-6 py-3 bg-[#c9a0dc] text-black font-semibold rounded-lg hover:bg-[#d4b3e6] transition-colors"
              >
                Back to sign-up
              </Link>
            ) : (
              <Link
                href={signInHref}
                className="inline-block px-6 py-3 bg-[#c9a0dc] text-black font-semibold rounded-lg hover:bg-[#d4b3e6] transition-colors"
              >
                Sign In
              </Link>
            )}
            {problem.appHint && <p className="text-gray-500 text-sm mt-4">{problem.appHint}</p>}
          </div>
        </div>
      </div>
    )
  }

  // Loading state
  return (
    <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        <div className="bg-[#16213e] rounded-2xl p-8 border border-white/10">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-[#c9a0dc]/20 flex items-center justify-center animate-pulse">
            <svg className="w-8 h-8 text-[#c9a0dc]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">Signing you in...</h1>
          <p className="text-gray-400">{waiting ? STILL_CONNECTING : 'Please wait while we verify your link.'}</p>
        </div>
      </div>
    </div>
  )
}

export default function MagicLinkPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center">
        <p className="text-gray-400">Loading...</p>
      </div>
    }>
      <MagicLinkContent />
    </Suspense>
  )
}
