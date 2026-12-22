// A management firm's optional BACKUP bank account (backend firm_backup,
// owner 12/21). GET /api/firms/payment-method also returns
// { backup: { type: 'bank', last4, bank_name } | null, backup_waiting_for_deposits }.
// Read defensively: anything missing reads as "no backup", never throws.

export type FirmBackup = {
  last4: string | null
  waiting: boolean
  has: boolean
}

export function readBackup(raw: unknown): FirmBackup | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const b = r.backup
  const has = !!b && typeof b === 'object' && !Array.isArray(b)
  const l4 = has ? (b as Record<string, unknown>).last4 : null
  return {
    has,
    last4: typeof l4 === 'string' && /^\d{2,4}$/.test(l4) ? l4 : null,
    waiting: r.backup_waiting_for_deposits === true,
  }
}

export const BACKUP_TITLE = 'Backup payment method (optional)'

export function backupText(b: FirmBackup | null): string {
  if (b?.has) {
    const tail = b.last4 ? ` ending ${b.last4}` : ''
    return `Backup: bank account${tail}. If your main payment method is declined, we pay that same bill from this account. You are never charged twice.`
  }
  return 'No backup yet. You can add a bank account we use only if your main payment method is declined.'
}

export function backupButton(b: FirmBackup | null): string {
  return b?.has ? 'Replace backup bank account' : 'Add a backup bank account'
}

export const BACKUP_WAITING_TEXT =
  'Your backup bank account is waiting for two small test deposits from Stripe (1–2 business days). ' +
  'Stripe emails you a link to confirm them.'

export const REMOVE_CONFIRM = 'Remove the backup bank account? Your main payment method keeps paying.'

// Back from Stripe's page (?backup=done|cancelled).
export function backupReturnMessage(param: string | null | undefined): string | null {
  if (param === 'done') return 'Backup saved. It can take a minute to show here.'
  if (param === 'cancelled') return 'Nothing was changed.'
  return null
}
