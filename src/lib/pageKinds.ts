/**
 * What every page of the site is, in one place (owner 2026-12-29). Google's,
 * Meta's and TikTok's scripts can read what is on a page and typed into it, and
 * landowner, parcel and mailing data never goes to an outside service. So they
 * run ONLY on 'public' pages, all of them.
 *
 * A new page must be added here: adEvents.test.mts fails until it is. A page
 * not listed has no ad tag. Import-free, so node can test it.
 *
 *   public  needs no sign-in, no secret in the address, no parcel or landowner data
 *   member  needs a sign-in
 *   token   its address carries a secret (also in next.config.js: stricter referrer)
 *   place   its address is a spot on the map
 * Everything under /admin is staff only and never has one.
 */
export type PageKind = 'public' | 'member' | 'token' | 'place'

export const PAGE_KINDS: Record<string, PageKind> = {
  '/': 'public',
  '/agents': 'public', // campaign short links: straight on to a plan page
  '/lenders': 'public',
  '/basic': 'public',
  '/premium': 'public',
  '/management-firm': 'public',
  '/image-gallery': 'public',
  '/expo-awards': 'public',
  '/contact': 'public',
  '/delete-account': 'public', // how to delete an account; the deleting is on /account
  '/go': 'public', // "get the app"; not when it was opened for a shared spot (PLACE_QUERY)
  '/privacy': 'public',
  '/terms': 'public',
  '/signin': 'public',
  '/signup': 'public',

  '/access': 'member',
  '/account': 'member', // but see CHECKOUT_RETURN in internalVisitor.ts
  '/account/areas': 'member',
  '/account/branding': 'member',
  '/account/firm-logo': 'member',
  '/account/note-categories': 'member',
  '/account/notifications': 'member',
  '/account/products': 'member',
  '/account/profile': 'member',
  '/account/referrals': 'member',
  '/account/subscription': 'member',
  '/account/team': 'member',
  '/configure-map': 'member',
  '/map-portfolio': 'member',
  '/tutorials': 'member',
  '/upgrade': 'member',

  '/3d-terrain': 'token',
  '/auth/magic-link': 'token',
  '/feedback/cancel': 'token',
  '/reset-password': 'token',
  '/unsubscribe': 'token',
  '/updates/confirm': 'token',
  '/updates/unsubscribe': 'token',
  '/verify': 'token',

  '/nav': 'place',
}

const ofKind = (kind: PageKind) => Object.keys(PAGE_KINDS).filter((path) => PAGE_KINDS[path] === kind)

export const AD_PAGES = ofKind('public')
export const SECRET_PAGES = ofKind('token')
