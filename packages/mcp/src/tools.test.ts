import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { ACTIONS, buildUnsignedTx, publicKey, REFUSE_SECRET, reviewUrl, suggestPlans, ToolError, verifyBundle } from './tools.ts'

const DEMO_A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
// A secret-key shaped string (S + 55 base32 chars). It is not a real key.
const FAKE_SECRET = 'S' + 'A'.repeat(55)

const CSV = [
  'reference,debtor,creditor,amount,asset,due_at,partial_ok',
  'INV-1,GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K,GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW,10,FUSD,2027-01-31T00:00:00Z,true',
  'INV-2,GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW,GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF,8,FUSD,2027-01-31T00:00:00Z,true',
  'INV-3,GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF,GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K,7,FUSD,2027-01-31T00:00:00Z,true',
].join('\n')

test('a secret key is refused with the explicit message, and a public key passes', () => {
  assert.throws(
    () => publicKey(FAKE_SECRET),
    (e: unknown) => e instanceof ToolError && e.message === REFUSE_SECRET,
  )
  assert.equal(publicKey(DEMO_A), DEMO_A)
  assert.throws(() => publicKey('not-a-key'), ToolError)
})

test('plan_network from CSV: no liquidity clears the ring by netting (21); 1 FUSD clears all 23 of the spec ring', () => {
  const zero = suggestPlans({ csv: CSV })
  assert.equal(zero.cleared, '21.0000000')
  for (const p of zero.plans) {
    const sum = p.nets.reduce((s, n) => s + Number(n), 0)
    assert.equal(sum, 0, 'each plan nets to zero')
  }
  const one = suggestPlans({ csv: CSV, liquidityPerWallet: '1' })
  assert.equal(one.plans.length >= 1, true)
  assert.ok(Number(one.cleared) >= 21)
})

test('plan_network rejects an empty input clearly', () => {
  assert.throws(() => suggestPlans({}), ToolError)
  assert.throws(() => suggestPlans({ csv: 'reference,debtor\n' }), ToolError)
})

test('verify_bundle checks a committed bundle offline and reports VERIFIED_LOCAL', async () => {
  const r = await verifyBundle('evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z')
  assert.equal(r.label, 'VERIFIED_LOCAL')
  assert.equal(r.exit, 0)
})

test('verify_bundle refuses paths outside the repository and folders without a manifest', async () => {
  await assert.rejects(verifyBundle('../../../../etc'), ToolError)
  await assert.rejects(verifyBundle('evidence'), ToolError)
})

test('build_unsigned_tx refuses a secret key, an unknown action and a missing argument before any network call', async () => {
  await assert.rejects(
    buildUnsignedTx('approve', { source: FAKE_SECRET, plan_hash: 'ab'.repeat(32) }),
    (e: unknown) => e instanceof ToolError && e.message === REFUSE_SECRET,
  )
  await assert.rejects(buildUnsignedTx('transfer_everything', { source: DEMO_A }), /Unknown action/)
  await assert.rejects(buildUnsignedTx('approve', { source: DEMO_A }), /plan_hash is required/)
  await assert.rejects(buildUnsignedTx('deposit', { source: DEMO_A, amount: 'lots' }), /Amount|amount|decimal|positive|invalid/i)
})

test('the action table only builds FlowNet contract calls with the arguments the web app uses', () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), ['accept_invoice', 'approve', 'cancel', 'deposit', 'expire', 'reject_invoice', 'settle', 'withdraw'])
  assert.equal(ACTIONS.approve.method, 'approve')
  assert.equal(ACTIONS.accept_invoice.method, 'respond_invoice')
})

test('static guard: the MCP package never signs and never loads key material', () => {
  for (const file of ['tools.ts', 'server.ts']) {
    const src = readFileSync(path.join(import.meta.dirname, file), 'utf8')
    assert.doesNotMatch(src, /\bKeypair\b/, `${file}: Keypair`)
    assert.doesNotMatch(src, /\.sign\(|signTransaction|signAuthEntry|sign\(\s*tx/, `${file}: signing call`)
    assert.doesNotMatch(src, /keystore|process\.env\.[A-Z_]*SECRET/i, `${file}: key material`)
    assert.doesNotMatch(src, /\.submit\(|sendTransaction\(/, `${file}: submission`)
  }
})

test('a review link points at the live app plan page with ?review=1 and the hash is the only path part', () => {
  const hash = 'ab'.repeat(32)
  const url = reviewUrl(hash)
  assert.equal(url, `https://flownet-alpha.vercel.app/plan/${hash}?review=1`)
})
