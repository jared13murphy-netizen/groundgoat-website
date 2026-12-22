import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAnswer, TEXT_MAX } from './cancelFeedback.ts'

const allowed = ['sales_out_of_date', 'numbers_didnt_match', 'other']

test('keeps only known reasons, once each', () => {
  const a = buildAnswer('tok', ['sales_out_of_date', 'hack', 'sales_out_of_date', 'numbers_didnt_match'], allowed, '', '')
  assert.deepEqual(a?.reasons, ['sales_out_of_date', 'numbers_didnt_match'])
  assert.equal(a?.t, 'tok')
})

test('an empty answer is not sent', () => {
  assert.equal(buildAnswer('tok', [], allowed, '  ', ''), null)
})

test('text is trimmed and capped', () => {
  const a = buildAnswer('tok', [], allowed, ' fresher sales ', 'x'.repeat(5000))
  assert.equal(a?.come_back, 'fresher sales')
  assert.equal(a?.comments?.length, TEXT_MAX)
})
