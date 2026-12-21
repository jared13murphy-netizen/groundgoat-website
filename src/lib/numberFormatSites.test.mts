// Enumeration test (owner 12/21: "No data can differ between page, modal,
// panel, report, etc."): every line of website code that rounds or formats a
// number must use numberFormat (THE one rounding, shared with the backend PDFs/
// emails and the phone app through number_format_spec.json) — or say on that line
// (or the line above) why it is not a printed land number:
//   // num-ok: <reason>     (a map coordinate, a pixel size, a bill amount, ...)
// A new screen that prints acres/prices/ratings with toFixed / toLocaleString /
// Intl / Math.round therefore fails here until it uses fmtAcres, fmtMoney …
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const files = execFileSync('git', ['ls-files', 'src'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(js|jsx|ts|tsx|mjs)$/.test(f) && !/\.test\.|numberFormat\.|\/__tests__\//.test(f));
const PRIMS = /\.toFixed\(|\.toLocaleString\(|Intl\.NumberFormat|\.toPrecision\(/;
const MATH = /Math\.(round|floor|ceil|trunc)\(/;
const HINT = /(\$|%|\bac\b|acre|rating|price|\btax|mile|tillable|timber|water|pasture|pond|\bpct|percent)/i;
const OK = /num-ok:\s*\S/;
const bad = [];
let sites = 0;
for (const f of files) {
  let src;
  try { src = readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (/\bfmt(Acres|Money|Rate|Tax|Pct|PctFraction|Rating|Count|Miles)?\(|\bfixed\(|\broundHalfUp\(/.test(line) && /numberFormat|fmt/.test(line)) sites += 1;
    const hit = PRIMS.test(line) || (MATH.test(line) && HINT.test(line));
    if (!hit) return;
    if (OK.test(line) || (i > 0 && OK.test(lines[i - 1]))) return;
    bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}
assert.equal(bad.length, 0, `${bad.length} line(s) round/format a number without numberFormat (use fmtAcres/fmtMoney/... or add "// num-ok: <reason>"):\n${bad.slice(0, Number(process.env.NF_SHOW || 80)).join('\n')}`);
console.log(`numberFormat sites ok (${files.length} files scanned, ${sites} formatter call lines)`);
