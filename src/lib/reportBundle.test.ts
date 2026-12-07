import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { bundleFilename, mergePdfs } from './reportBundle'

async function pdf(pages: number): Promise<ArrayBuffer> {
  const d = await PDFDocument.create()
  for (let i = 0; i < pages; i++) d.addPage([300 + i, 400])
  const b = await d.save()
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

test('joins every page, in the order given', async () => {
  const out = await PDFDocument.load(await mergePdfs([await pdf(2), await pdf(1), await pdf(3)]))
  assert.equal(out.getPageCount(), 6)
  assert.deepEqual(out.getPages().map((p) => Math.round(p.getWidth())), [300, 301, 300, 300, 301, 302])
})

test('one file name, underscores only', () => {
  assert.equal(bundleFilename('Smith & Sons - North 80', 4, new Date(2026, 11, 7)), 'Smith_Sons_North_80_4_Reports_2026_12_07.pdf')
  assert.equal(bundleFilename(null, 2, new Date(2026, 0, 5)), 'Ground_Goat_2_Reports_2026_01_05.pdf')
})
