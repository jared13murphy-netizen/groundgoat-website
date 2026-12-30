// The owner's "Questionnaire answers" card: written answers come a page at a
// time from the server's own mark, and a failed page keeps what is shown.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../components/admin/FinanceQuestionnaire.tsx', import.meta.url), 'utf8')
assert.match(src, /questionnaire\/written\?key=\$\{encodeURIComponent\(q\.key\)\}&before=\$\{encodeURIComponent\(next\)\}/)
assert.match(src, /setRows\(old => \[\.\.\.old, \.\.\.page\.written\]\)\s*setNext\(page\.next \|\| null\)/)
assert.match(src, /catch \{\s*setError\(true\)\s*\} finally \{\s*setBusy\(false\)/)
assert.match(src, /\{next && <button/)
assert.match(src, /if \(busy \|\| !next\) return/)
console.log('questionnaire card: ok')
