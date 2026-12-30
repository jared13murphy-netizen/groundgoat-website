'use client'

import { useState, useEffect, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { CheckCircle, XCircle, Loader2 } from 'lucide-react'
import { keepTrying, linkHeaders, readOrAskAgain, isStopped, STILL_CONNECTING } from '@/lib/keepTrying'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

function VerifyContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const token = searchParams.get('token')
  
  const [status, setStatus] = useState<'loading' | 'success' | 'used' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    if (!token) {
      setStatus('error')
      setMessage('No verification token provided')
      return
    }

    let live = true
    const verifyEmail = async () => {
      try {
        const response = await keepTrying(
          async (tries) => readOrAskAgain(await fetch(`${API_URL}/api/auth/verify?token=${encodeURIComponent(token)}`,
            { headers: linkHeaders(tries), signal: AbortSignal.timeout?.(20000) })),
          { alive: () => live, onWaiting: () => setWaiting(true) },
        )
        if (response.ok) {
          setStatus('success')
          setMessage('Your email has been verified!')
        } else if (response.body?.code === 'already_used') {
          setStatus('used')
          setMessage(response.body.detail)
        } else {
          setStatus('error')
          setMessage(response.body?.detail || 'This link was already used or has expired.')
        }
      } catch (err) {
        if (isStopped(err)) return
        setStatus('error')
        setMessage('This link was already used or has expired.')
      }
    }

    verifyEmail()
    return () => { live = false }
  }, [token])

  return (
    <div className="min-h-screen bg-gg-black flex items-center justify-center pt-24 pb-12">
      <div className="max-w-md w-full mx-auto px-6">
        <div className="card text-center">
          {status === 'loading' && (
            <>
              <Loader2 className="text-gg-pink mx-auto mb-4 animate-spin" size={64} />
              <h1 className="font-display text-2xl font-bold text-white mb-4">
                Verifying Your Email
              </h1>
              <p className="text-gg-gray-400">
                {waiting ? STILL_CONNECTING : 'Please wait...'}
              </p>
            </>
          )}

          {status === 'success' && (
            <>
              <CheckCircle className="text-green-500 mx-auto mb-4" size={64} />
              <h1 className="font-display text-2xl font-bold text-white mb-4">
                Email Verified!
              </h1>
              <p className="text-gg-gray-400 mb-8">
                {message}
              </p>
              <Link href="/account" className="btn-primary inline-block">
                Go to Account
              </Link>
            </>
          )}

          {status === 'used' && (
            <>
              <CheckCircle className="text-green-500 mx-auto mb-4" size={64} />
              <h1 className="font-display text-2xl font-bold text-white mb-4">
                Link Already Used
              </h1>
              <p className="text-gg-gray-400 mb-8">
                {message}
              </p>
              <Link href="/signin" className="btn-primary inline-block">
                Sign In
              </Link>
            </>
          )}

          {status === 'error' && (
            <>
              <XCircle className="text-red-500 mx-auto mb-4" size={64} />
              <h1 className="font-display text-2xl font-bold text-white mb-4">
                Link Not Valid
              </h1>
              <p className="text-gg-gray-400 mb-8">
                {message}
              </p>
              <div className="space-y-4">
                <Link href="/account" className="btn-primary inline-block w-full">
                  Go to Account
                </Link>
                <p className="text-gg-gray-500 text-sm">
                  You can request a new verification email from your account page.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function VerifyPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 className="text-gg-pink animate-spin" size={48} />
      </div>
    }>
      <VerifyContent />
    </Suspense>
  )
}
