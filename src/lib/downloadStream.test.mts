/** Run with: node src/lib/downloadStream.test.mts
 *  Fakes run at 1/1000 time: 1 "s" = 1 ms (first byte 120, stall 60). */
import assert from 'node:assert/strict'
import { DOWNLOAD_FIRST_BYTE_MS, DOWNLOAD_IDLE_MS, fetchWithStallGuard } from './downloadStream.ts'
import { runBatch } from './reportBatch.ts'

const S = 1  // one fake second, in ms
const OPTS = { firstByteMs: 120 * S, idleMs: 60 * S }
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
let passed = 0
async function test(name: string, fn: () => Promise<void> | void) { await fn(); passed++; console.log('PASS ', name) }

/** A fake server: headers after `headersAfter`, then each chunk after its
 *  own delay. Aborting the signal errors the body, as a browser does. */
function fakeFetch(opts: { headersAfter?: number; gaps: number[]; status?: number; type?: string }) {
  return (signal: AbortSignal) => new Promise<Response>((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    signal.addEventListener('abort', onAbort, { once: true })
    setTimeout(() => {
      if (signal.aborted) return
      signal.removeEventListener('abort', onAbort)
      let i = 0
      const body = new ReadableStream<Uint8Array>({
        start(c) { signal.addEventListener('abort', () => { try { c.error(new Error('aborted')) } catch { /* closed */ } }, { once: true }) },
        async pull(c) {
          if (i >= opts.gaps.length) { c.close(); return }
          await tick(opts.gaps[i])
          if (signal.aborted) return
          c.enqueue(new Uint8Array([i % 256])); i++
        },
      })
      resolve(new Response(body, { status: opts.status ?? 200, headers: {
        'content-type': opts.type ?? 'application/pdf', 'content-disposition': 'attachment; filename="Smith_Soil_Map.pdf"' } }))
    }, opts.headersAfter ?? 0)
  })
}

await test('limits are 120 s to first byte and 60 s with no bytes', () => {
  assert.equal(DOWNLOAD_FIRST_BYTE_MS, 120_000); assert.equal(DOWNLOAD_IDLE_MS, 60_000)
})
await test('a slow line: a chunk every 30 s for 5 minutes completes (no total ceiling)', async () => {
  const res = await fetchWithStallGuard(fakeFetch({ headersAfter: 5 * S, gaps: Array(10).fill(30 * S) }), OPTS)
  assert.equal(res.status, 200); assert.equal(res.ok, true)
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="Smith_Soil_Map.pdf"')
  const bytes = new Uint8Array(await res.arrayBuffer())
  assert.deepEqual(Array.from(bytes), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
})
await test('callers still get a Blob with the PDF type (ReportJobsIndicator) and an ArrayBuffer (report bundle)', async () => {
  const blob = await (await fetchWithStallGuard(fakeFetch({ gaps: [1, 1, 1] }), OPTS)).blob()
  assert.equal(blob.size, 3); assert.equal(blob.type, 'application/pdf')
  const ab = await (await fetchWithStallGuard(fakeFetch({ gaps: [1, 1] }), OPTS)).arrayBuffer()
  assert.equal(ab.byteLength, 2)
})
await test('an error answer still reads as JSON (the download button shows its detail)', async () => {
  const res = await fetchWithStallGuard(async () => new Response(JSON.stringify({ detail: 'Gone' }), { status: 410 }), OPTS)
  assert.equal(res.ok, false); assert.equal(res.status, 410); assert.deepEqual(await res.json(), { detail: 'Gone' })
})
await test('a body that stalls for more than 60 s is stopped', async () => {
  await assert.rejects(fetchWithStallGuard(fakeFetch({ gaps: [10 * S, 10 * S, 90 * S, 1] }), OPTS), (e: any) => e.name === 'TimeoutError')
})
await test('a first byte later than 120 s is stopped', async () => {
  await assert.rejects(fetchWithStallGuard(fakeFetch({ headersAfter: 150 * S, gaps: [1] }), OPTS), (e: any) => e.name === 'TimeoutError')
})
await test('a stalled download is tried again by the batch and the report completes', async () => {
  let attempt = 0; let got: number[] = []
  const r = await runBatch([{ kind: 'aerial', groundId: null, groundName: null }], async () => async () => async () => {
    attempt++
    // 1st try stalls 90 s mid-body; 2nd try arrives normally.
    const res = await fetchWithStallGuard(fakeFetch({ gaps: attempt === 1 ? [5 * S, 90 * S, 1] : [5 * S, 5 * S, 5 * S] }), OPTS)
    got = Array.from(new Uint8Array(await res.arrayBuffer()))
  }, { sleep: async () => {} })
  assert.equal(attempt, 2); assert.equal(r.done, 1); assert.equal(r.failed.length, 0)
  assert.deepEqual(got, [0, 1, 2])
})
await test('no body stream → the answer is handed back as it came', async () => {
  const plain = { body: null, status: 200, ok: true } as unknown as Response
  assert.equal(await fetchWithStallGuard(async () => plain, OPTS), plain)
})
console.log(`\n${passed} passed`)
