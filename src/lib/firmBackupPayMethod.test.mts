// Firm backup bank account box (backend firm_backup). Run: node src/lib/firmBackupPayMethod.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readBackup, backupText, backupButton, backupReturnMessage, BACKUP_TITLE } from './firmBackupPayMethod.ts'

for (const bad of [null, undefined, 'x', [], 3]) assert.equal(readBackup(bad), null)
const none = readBackup({ method: 'card', last4: '4242' })
assert.deepEqual(none, { has: false, last4: null, waiting: false })
assert.match(backupText(none), /^No backup yet/)
assert.equal(backupButton(none), 'Add a backup bank account')

const has = readBackup({ backup: { type: 'bank', last4: '6789', bank_name: 'X' }, backup_waiting_for_deposits: false })
assert.deepEqual(has, { has: true, last4: '6789', waiting: false })
assert.match(backupText(has), /bank account ending 6789/)
assert.match(backupText(has), /never charged twice/)
assert.equal(backupButton(has), 'Replace backup bank account')

assert.equal(readBackup({ backup: null, backup_waiting_for_deposits: true })?.waiting, true)
assert.equal(readBackup({ backup: { last4: '<b>' } })?.last4, null)
assert.equal(backupReturnMessage('done'), 'Backup saved. It can take a minute to show here.')
assert.equal(backupReturnMessage('cancelled'), 'Nothing was changed.')
assert.equal(backupReturnMessage('x'), null)
assert.match(BACKUP_TITLE, /optional/)

// the Team page shows the backup box right under the main payment method
const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.indexOf('<FirmPayMethod />') > 0 && page.indexOf('<FirmBackupPayMethod />') > page.indexOf('<FirmPayMethod />'))
const comp = readFileSync(new URL('../components/FirmBackupPayMethod.tsx', import.meta.url), 'utf8')
assert.ok(comp.includes('/api/firms/backup-payment-method/setup') && comp.includes("method: 'DELETE'"))
console.log('firmBackupPayMethod: ok')
