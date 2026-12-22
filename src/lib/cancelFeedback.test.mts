import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAnswer, TEXT_MAX } from './cancelFeedback.ts'

const allowed = ['not_using', 'done_for_now', 'one_project', 'forgot', 'missing_feature', 'other_tool', 'other']

test('keeps only known reasons, once each', () => {
  const a = buildAnswer('tok', ['not_using', 'hack', 'not_using', 'forgot', 'too_expensive'], allowed, '', '')
  assert.deepEqual(a?.reasons, ['not_using', 'forgot'])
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

test('follow-up boxes count only while their reason is ticked', () => {
  const on = buildAnswer('tok', ['missing_feature', 'other_tool'], allowed, '', '', ' offline maps ', ' Land.id ')
  assert.equal(on?.feature_text, 'offline maps')
  assert.equal(on?.tool_text, 'Land.id')
  const off = buildAnswer('tok', ['other_tool'], allowed, '', '', 'left over', 'Land.id')
  assert.equal(off?.feature_text, null)
  assert.equal(off?.tool_text, 'Land.id')
  assert.equal(buildAnswer('tok', ['missing_feature'], allowed, '', '', '', '')?.feature_text, null)
})

test('removed choices are not accepted', () => {
  for (const gone of ['too_expensive', 'sales_out_of_date', 'numbers_didnt_match', 'missing_area', 'hard_to_use']) {
    assert.equal(buildAnswer('tok', [gone], allowed, '', ''), null)
  }
})
