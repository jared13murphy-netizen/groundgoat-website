// Is there unsaved work on this page? Editors say so (lib/useUnsavedWork);
// lib/fetchWithAuth asks before it leaves for /signin on its own, so a
// background read can never throw a drawing away. Import-free, so node runs
// the tests directly.

const unsaved = new Set<object>()

export function setUnsavedWork(owner: object, on: boolean): void {
  if (on) unsaved.add(owner)
  else unsaved.delete(owner)
}
export function hasUnsavedWork(): boolean { return unsaved.size > 0 }

/** Sent on window when the sign-in ended and the page stayed for unsaved work. */
export const SIGNIN_ENDED_EVENT = 'gg-signin-ended'
