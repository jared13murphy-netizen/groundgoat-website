// THE SIGN-OUT RULE, the pages' half (owner 12/23). lib/apiRoute holds the
// "who am I" and "what plan" reads until our server itself answers, so a
// page only ever sees a yes or our server's own "not signed in". This is
// the other half: a page's catch block catches everything that went wrong
// in its try (a list that failed to load, an answer that would not parse),
// and may send the person to sign-in or the home page ONLY when the thing
// caught is that "not signed in" answer. Anything else: the page stays.
// Import-free, so node tests it directly (lib/apiRoute.test.mts).

/** What a page throws when our server said this person is not signed in. */
export const SIGNED_OUT = 'Not authenticated'

/** May this catch block send the person to sign-in / home? */
export function mayLeavePage(caught: unknown): boolean {
  return caught instanceof Error && caught.message === SIGNED_OUT
}
