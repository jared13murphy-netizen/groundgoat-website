import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tractImageAddress } from './tractImage.ts'

const API = 'https://api.example'

// the API's versioned address is kept, so a redrawn picture shows at once
assert.equal(tractImageAddress(`${API}/api/tracts/t1/image?v=abc12345`, 't1', API),
  `${API}/api/tracts/t1/image?v=abc12345&w=600&q=80`)
assert.equal(tractImageAddress('https://old.host/api/tracts/t1/image', 't1', API),
  `${API}/api/tracts/t1/image?w=600&q=80`)
// no image_url: the old address
for (const none of [null, undefined, '', '  ']) {
  assert.equal(tractImageAddress(none, 't1', API), `${API}/api/tracts/t1/image?w=600&q=80`)
}
// a picture that is not ours is left alone
assert.equal(tractImageAddress('https://cdn.example/x.jpg', 't1', API), 'https://cdn.example/x.jpg')

const panel = readFileSync(new URL('../components/portal/PortalTractDetail.tsx', import.meta.url), 'utf8')
assert.match(panel, /sameOrigin\(tractImageAddress\(media\.image_url, mediaTractId, API_URL\)\)/)
assert.ok(!/\/api\/tracts\/\$\{mediaTractId\}\/image/.test(panel), 'the panel no longer builds the address itself')
