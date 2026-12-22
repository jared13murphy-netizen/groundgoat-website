// The shared number spec (number_format_spec.json, the same file in the
// backend, website and app): the website's formatter must print every golden
// vector exactly like the backend's PDFs/emails and the phone app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { KINDS, NULL_TEXT, fmt, fixed, roundHalfUp } from './numberFormat.ts';

const raw = readFileSync(new URL('./number_format_spec.json', import.meta.url), 'utf8');
const spec = JSON.parse(raw);
// Same bytes as backend number_format_spec.json and website src/lib/number_format_spec.json.
export const SPEC_SHA256 = createHash('sha256').update(raw).digest('hex');
assert.equal(SPEC_SHA256, readFileSync(new URL('./number_format_spec.sha256', import.meta.url), 'utf8').trim());
assert.deepEqual(KINDS, spec.kinds, 'numberFormat.js KINDS == number_format_spec.json kinds');
assert.equal(NULL_TEXT, spec.null_text);
let n = 0;
for (const v of spec.vectors) {
  assert.equal(fmt(v.in, v.kind), v.out, `${v.kind}(${JSON.stringify(v.in)})`);
  n += 1;
}
assert.equal(roundHalfUp(3.05, 1), 3.1);
assert.equal(roundHalfUp(107.27 + 160.0 + 146.18, 1), 413.5);
assert.equal(roundHalfUp(-0.004, 2), 0);
assert.equal(fixed(1234.5, 0), '1,235');
assert.equal(fixed(-2.5, 0, false), '-3');
assert.equal(fixed(null, 1), null);
console.log(`numberFormat ok (${n} shared vectors)`);
