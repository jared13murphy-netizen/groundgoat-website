/**
 * Taxable Acres + Property Tax rows for the parcel panel — read, never chosen.
 *
 * Owner 12/20: "We have to show correct taxable acres ... and we have to always
 * show current property tax amounts." The server now picks the county's own
 * assessor acres and the newest billed tax year per county (backend
 * assessor_fields.py) and sends them as `assessor_fields` on every
 * /api/regrid/parcel answer. The website only displays those strings, so the
 * panel, the app, the PDF and the spreadsheet can never differ.
 *
 * A server that has not been updated sends no `assessor_fields`: the rows fall
 * back to exactly what the panel showed before (gisacre / taxamt / taxyear).
 *
 * Zero local imports so `node src/lib/assessorRows.test.ts` runs bare.
 */

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtAcres, fmtTax } from './numberFormat.ts'

export interface AssessorRows {
  /** "158.42" or null (row hidden). */
  taxableAcres: string | null
  /** "Property Tax (2025)" or null (row hidden). */
  taxLabel: string | null
  /** "$1,234.56" or null (row hidden). */
  taxValue: string | null
  /** true when the strings came from the server's assessor_fields. */
  fromServer: boolean
}

function legacyAcres(n: any): string | null {
  const v = typeof n === 'number' ? n : (n != null && String(n).trim() !== '' ? Number(n) : NaN)
  if (!isFinite(v) || v <= 0) return null
  return fmtAcres(v)
}

function legacyMoney(n: any): string | null {
  const v = typeof n === 'number' ? n : (n ? Number(n) : NaN)
  if (!isFinite(v) || v === 0) return null
  return fmtTax(v)
}

const str = (v: any): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** True when the record carries the server's resolved assessor fields. */
export function hasAssessorFields(record: any): boolean {
  const a = record?.assessor_fields
  return !!a && typeof a === 'object' && !Array.isArray(a)
}

export function assessorRows(record: any): AssessorRows {
  if (hasAssessorFields(record)) {
    const a = record.assessor_fields
    const taxValue = str(a.tax_amount_display)
    const taxLabel = taxValue ? str(a.tax_label) : null
    return {
      taxableAcres: str(a.taxable_acres_display),
      taxLabel,
      taxValue: taxLabel ? taxValue : null,
      fromServer: true,
    }
  }
  // Older server: today's behaviour, unchanged.
  const taxValue = legacyMoney(record?.taxamt ?? null)
  const yr = record?.taxyear ?? null
  return {
    taxableAcres: legacyAcres(record?.gisacre ?? null),
    taxLabel: taxValue ? (yr ? `Property Tax (${yr})` : 'Property Tax') : null,
    taxValue,
    fromServer: false,
  }
}
