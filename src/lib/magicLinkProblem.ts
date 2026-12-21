// The words on /auth/magic-link when a link cannot sign the person in
// (12/20 audit W4). The old page told everyone to "generate a new one from
// the app": wrong for a website sign-up and for a reminder email's link.
// Every case now leads to Sign In (which sends a person with no plan on to
// the plan step); a network failure offers Try again instead, because the
// link may still be good. Import-free so node can test it directly.

export interface MagicLinkProblem {
  title: string
  body: string
  /** true = show "Try again" (reload) instead of Sign In. */
  retry: boolean
  /** Extra line for a tab the app opened. */
  appHint: string | null
  /** A sign-up's verify link (&k=signup, 12/21): the button goes back to
   *  the sign-up page instead of Sign In (no account may exist yet). */
  toSignup?: boolean
}

/** `detail` = the server's answer (or 'network'); `fromApp` = &app= present. */
export function magicLinkProblem(detail: string, fromApp: boolean, signup = false): MagicLinkProblem {
  if (signup && detail !== 'network') {
    if (detail === 'This magic link has already been used') {
      return { title: 'Link already used', body: 'This email is already verified. Sign in to continue.', retry: false, appHint: null }
    }
    if (detail === 'This magic link has expired') {
      return { title: 'Link expired', body: 'This link has expired. Go back to the sign-up page to get a new code.',
        retry: false, appHint: null, toSignup: true }
    }
    return { title: 'Link not valid', body: 'This link no longer works. Use the newest email we sent, or go back to the sign-up page.',
      retry: false, appHint: null, toSignup: true }
  }
  const appHint = fromApp ? 'Or go back to the Ground Goat app and tap the button again for a new link.' : null
  if (detail === 'network') {
    return { title: "We couldn't reach Ground Goat", body: 'Check your connection, then try again.', retry: true, appHint: null }
  }
  if (detail === 'This magic link has already been used') {
    return { title: 'Link already used', body: 'This sign-in link was already used. Sign in to continue.', retry: false, appHint }
  }
  if (detail === 'This magic link has expired') {
    return { title: 'Link expired', body: 'This sign-in link has expired. Sign in to continue.', retry: false, appHint }
  }
  return { title: 'Link not valid', body: "This sign-in link isn't valid. Sign in to continue.", retry: false, appHint }
}
