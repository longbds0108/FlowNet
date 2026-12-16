import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ALLOWED_USDC_PHRASES, findStrayTerm } from './branding.ts'

test('a USDC label in the app is reported with its context', () => {
  const hits = findStrayTerm('Fund the vault with 1,000 USDC today', 'USDC', ALLOWED_USDC_PHRASES)
  assert.equal(hits.length, 1)
  assert.match(hits[0].context, /1,000 USDC today/)
})

test('the explanation sentence about Testnet is allowed, in either apostrophe form', () => {
  assert.equal(findStrayTerm('Circle’s Testnet USDC could not be obtained automatically.', 'USDC', ALLOWED_USDC_PHRASES).length, 0)
  assert.equal(findStrayTerm("Circle's Testnet USDC could not be obtained automatically.", 'USDC', ALLOWED_USDC_PHRASES).length, 0)
})

test('the roadmap sentence is allowed, but the same word elsewhere is not', () => {
  const text = 'Roadmap: a Mainnet version would need a real stablecoin such as USDC. Also 5 USDC here.'
  const hits = findStrayTerm(text, 'USDC', ALLOWED_USDC_PHRASES)
  assert.equal(hits.length, 1)
  assert.match(hits[0].context, /5 USDC here/)
})

test('text without the term is clean', () => {
  assert.deepEqual(findStrayTerm('Only FUSD here', 'USDC', ALLOWED_USDC_PHRASES), [])
})
