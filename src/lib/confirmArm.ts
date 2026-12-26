/**
 * A red "are you sure" button that a double-click cannot press (owner 12/26).
 * A customer in her free trial cancelled her only plan 18 s after upgrading:
 * the first "Cancel" opens the confirm, and the second click of a
 * double-click landed on the red "Cancel Subscription" in the same spot.
 * The red button now ignores clicks until the confirm has been open this long.
 */
export const CONFIRM_ARM_MS = 1000

/** Has the confirm opened at `openedAt` been open long enough to press? */
export function confirmArmed(openedAt: number | null, now: number, armMs: number = CONFIRM_ARM_MS): boolean {
  return openedAt != null && now - openedAt >= armMs
}
