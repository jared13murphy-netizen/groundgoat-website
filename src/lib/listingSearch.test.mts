// Auctions / Results search agrees with the server's place search (12/17).
// Run: node src/lib/listingSearch.test.mts
import assert from 'node:assert/strict'
import { listingMatchesSearch as m, stateCode } from './listingSearch.ts'

const L = (county: string, state: string, company = '') => ({ county, state, company_name: company })
const storyIA = L('Story', 'IA'), storyFull = L('Story', 'Iowa'), clayIA = L('Clay', 'IA'), claytonIA = L('Clayton', 'IA')
const storyCountyStored = L('Story County', 'IA')
const hancockIL = L('Hancock', 'IL'), hancockMO = L('Hancock', 'MO')
const allenIN = L('Allen', 'Indiana'), ark = L('Benton', 'AR'), kan = L('Butler', 'KS'), colo = L('Weld', 'CO')
const dewitt = L('De Witt', 'IL'), parish = L('Caddo', 'LA'), ny = L('Kings', 'NY')

// County, County / Co. / Parish never required
for (const q of ['Story County', 'Story Co.', 'Story Co', 'story county', 'Story Parish'])
  assert.ok(m(storyIA, q) && m(storyFull, q) && m(storyCountyStored, q), q)
assert.ok(m(parish, 'Caddo Parish') && m(parish, 'Caddo County'))
// whole name: Clay is not Clayton
assert.ok(m(clayIA, 'Clay County') && !m(claytonIA, 'Clay County') && !m(claytonIA, 'Clay, IA'))
// county + state, three ways; other states drop out
for (const q of ['Story County, IA', 'Story County Iowa', 'Story, IA', 'Story County, Iowa', 'Story IA']) {
  assert.ok(m(storyIA, q) && m(storyFull, q), q)
  assert.ok(!m(L('Story', 'WY'), q), q + ' other state')
}
assert.ok(m(hancockIL, 'Hancock IL') && !m(hancockMO, 'Hancock IL') && m(hancockIL, 'Hancock, IL'))
// state code alone / after a comma: that state only, never inside words
assert.ok(m(storyIA, 'ia') && m(storyFull, 'IA') && !m(allenIN, 'ia'))
assert.ok(m(storyIA, ', ia') === m(storyIA, 'ia'))
assert.ok(m(allenIN, 'IN') && m(allenIN, 'Indiana') && !m(storyIA, 'IN'))
// Kansas is not Arkansas; CO alone = Colorado; full name alone
assert.ok(m(kan, 'Kansas') && !m(ark, 'Kansas') && m(ark, 'Arkansas'))
assert.ok(m(colo, 'CO') && !m(storyIA, 'CO') && m(colo, 'Colorado'))
assert.ok(m(ny, 'New York') && m(ny, 'Kings, NY') && m(ny, 'Kings County New York'))
assert.ok(m(storyIA, 'Iowa') && !m(allenIN, 'Iowa'))
// multi-word counties and companies keep working
assert.ok(m(dewitt, 'De Witt') && m(dewitt, 'de witt, il') && m(dewitt, 'De Witt County'))
const sull = L('Clay', 'IA', 'Sullivan Auctioneers'), coName = L('Polk', 'IA', 'Smith Land Co.')
assert.ok(m(sull, 'Sullivan') && m(sull, 'sullivan auctioneers') && !m(L('Clay', 'IA', 'Other'), 'Sullivan'))
assert.ok(m(coName, 'Smith Land Co'))
assert.ok(m(storyIA, '') && m(storyIA, '   '))
assert.equal(stateCode('Iowa'), 'IA'); assert.equal(stateCode('ia'), 'IA'); assert.equal(stateCode('Arkansas'), 'AR'); assert.equal(stateCode('xx'), null)
console.log('listingSearch ok')
