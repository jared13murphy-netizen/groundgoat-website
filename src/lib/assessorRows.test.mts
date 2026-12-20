/**
 * assessorRows — the parcel panel's Taxable Acres + Property Tax rows.
 * New server: the server's assessor_fields strings, verbatim. Older server:
 * today's gisacre / taxamt / taxyear rows. No test harness: run with
 *   node src/lib/assessorRows.test.mts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assessorRows, hasAssessorFields } from './assessorRows.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log(`ok - ${name}`) }

// Shapes taken from the backend contract test (tests/test_assessor_fields_api.py).
const SD_LEGAL = {
  gisacre: 160.11, ll_gisacre: 160.11, taxamt: null, taxyear: null,
  assessor_fields: {
    version: 1, taxable_acres: 158.42, taxable_acres_display: '158.42',
    taxable_acres_source: 'county_legal', taxable_acres_reason: null,
    calculated_acres: 160.11, calculated_acres_display: '160.11',
    tax_amount: 1054.26, tax_amount_display: '$1,054.26', tax_year: 2025,
    tax_label: 'Property Tax (2025)', tax_source: 'county_bill', tax_is_current: true, tax_reason: null,
  },
}

test('server fields win over the old gisacre/taxamt columns', () => {
  const r = assessorRows(SD_LEGAL)
  assert.equal(r.fromServer, true)
  assert.equal(r.taxableAcres, '158.42')        // not 160.11 (map area)
  assert.equal(r.taxLabel, 'Property Tax (2025)')
  assert.equal(r.taxValue, '$1,054.26')
})

test('server says no assessor acres: row hides, never the map area', () => {
  const r = assessorRows({ ...SD_LEGAL, assessor_fields: { ...SD_LEGAL.assessor_fields,
    taxable_acres: null, taxable_acres_display: null, taxable_acres_reason: 'none_in_county_data' } })
  assert.equal(r.taxableAcres, null)
})

test('server says no bill: tax row hides even if the old taxamt is set', () => {
  const r = assessorRows({ ...SD_LEGAL, taxamt: 999, taxyear: 2019, assessor_fields: { ...SD_LEGAL.assessor_fields,
    tax_amount: null, tax_amount_display: null, tax_label: null, tax_year: null, tax_reason: 'no_bill_in_county_data' } })
  assert.equal(r.taxLabel, null)
  assert.equal(r.taxValue, null)
})

test('tax label always carries what the server sent (year or "year not reported")', () => {
  const r = assessorRows({ assessor_fields: { tax_amount_display: '$832.76',
    tax_label: 'Property Tax (year not reported by county)' } })
  assert.equal(r.taxLabel, 'Property Tax (year not reported by county)')
  assert.equal(r.taxValue, '$832.76')
})

test('older server (no assessor_fields): exactly the old rows', () => {
  const r = assessorRows({ gisacre: 79.62421, taxamt: 2262.96, taxyear: '2024' })
  assert.equal(r.fromServer, false)
  assert.equal(r.taxableAcres, '79.62')
  assert.equal(r.taxLabel, 'Property Tax (2024)')
  assert.equal(r.taxValue, '$2,262.96')
  const z = assessorRows({ gisacre: 0, taxamt: 0 })
  assert.equal(z.taxableAcres, null)
  assert.equal(z.taxValue, null)
  assert.equal(assessorRows({ taxamt: 10 }).taxLabel, 'Property Tax')
})

test('null / junk records never throw', () => {
  assert.equal(hasAssessorFields(null), false)
  assert.equal(hasAssessorFields({ assessor_fields: [] }), false)
  assert.deepEqual(assessorRows(null), { taxableAcres: null, taxLabel: null, taxValue: null, fromServer: false })
  assert.equal(assessorRows({ assessor_fields: {} }).taxableAcres, null)
})

test('the parcel panel renders these rows, never gisacre / taxamt directly', () => {
  const src = readFileSync(new URL('../components/map/parcelDetailFields.tsx', import.meta.url), 'utf8')
  assert.match(src, /const assessor = assessorRows\(record\)/)
  assert.match(src, /<DetailRow label="Taxable Acres" value=\{d\.assessor\.taxableAcres\} \/>/)
  assert.match(src, /<DetailRow label=\{d\.assessor\.taxLabel\} value=\{d\.assessor\.taxValue\} \/>/)
  assert.doesNotMatch(src, /fmtTaxableAcres\(d\.taxableAcres\)/)
  assert.doesNotMatch(src, /fmtMoneyCents\(d\.taxamt\)/)
})

console.log(`\n${passed} passed`)
