import { test } from 'node:test'
import assert from 'node:assert/strict'

import { invoiceId, networkId, planHash, receiptDigest, refDigest } from '@flownet/schema'

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { bundleFrom, checkBundle } from './checks.ts'
import { verify } from './cli.ts'
import { buildUiBundle, entriesFromUiBundle, isUiBundleText, UI_BUNDLE_FORMAT, type UiBundleInput, type UiSnapshot } from './uiBundle.ts'

// Public Testnet values and addresses from the canonical evidence bundle (synthetic test wallets).
const PASSPHRASE = 'Test SDF Network ; September 2015'
const CONTRACT = 'CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ'
const TOKEN = 'CBJBGJUIQYN7TXVIWKBWA4FAZJWJJDGUSV47H3S5VHC4LK7PAMHNUNCU'
const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K' // debtor, funds 5
const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW' // creditor
const REF = 'R261216T0001-INV-001'
const NONCE = 'a1'.repeat(32)
const EXPIRES = '1797351264'
const SETTLED_AT = '1797300000'
const LEDGER = 6265300
const NET = networkId(PASSPHRASE)
const ID = invoiceId({ networkId: NET, contract: CONTRACT, creditor: B, debtor: A, refDigest: refDigest(REF) })
const AMOUNT = '5000000'

function scenario(): UiBundleInput {
  const lines = [{ invoiceId: ID, expectedVersion: '0', applied: AMOUNT }]
  const hash = planHash({
    networkId: NET,
    contract: CONTRACT,
    token: TOKEN,
    proposer: A,
    nonce: NONCE,
    expiresAt: BigInt(EXPIRES),
    lines: lines.map((l) => ({ invoiceId: l.invoiceId, expectedVersion: 0n, applied: BigInt(AMOUNT) })),
  })
  const digest = receiptDigest({
    plan: hash,
    settledAt: BigInt(SETTLED_AT),
    totalApplied: 5000000n,
    totalPaid: 5000000n,
    outcome: [{ invoiceId: ID, applied: 5000000n, remainingAfter: 0n, versionAfter: 1n }],
  })
  const inv = (remaining: string, version: string, status: string) => ({
    id: ID,
    reference: REF as string | null,
    creditor: B,
    debtor: A,
    face: AMOUNT,
    remaining,
    version,
    status,
    partialOk: true,
  })
  const before: UiSnapshot = {
    readAtUtc: '2026-12-16T10:00:00.000Z',
    invoices: [inv(AMOUNT, '0', 'Open')],
    vaults: { [A]: { available: AMOUNT, locked: '0' }, [B]: { available: '0', locked: '0' } },
    tokenBalances: { [A]: '0', [B]: '0', [CONTRACT]: AMOUNT },
    totalLiability: AMOUNT,
    surplus: '0',
  }
  const after: UiSnapshot = {
    readAtUtc: '2026-12-16T10:01:00.000Z',
    invoices: [inv('0', '1', 'Paid')],
    vaults: { [A]: { available: '0', locked: '0' }, [B]: { available: '0', locked: '0' } },
    tokenBalances: { [A]: '0', [B]: AMOUNT, [CONTRACT]: '0' },
    totalLiability: '0',
    surplus: '0',
  }
  return {
    networkPassphrase: PASSPHRASE,
    contractId: CONTRACT,
    token: TOKEN,
    walletName: 'Test wallet',
    plan: { hash, proposer: A, nonce: NONCE, expiresAt: EXPIRES, status: 'Settled', lines, members: [A, B] },
    before,
    after,
    receipt: { settledAt: SETTLED_AT, ledger: LEDGER, totalApplied: AMOUNT, totalPaid: AMOUNT, digest },
    exportedAtUtc: '2026-12-16T10:02:00.000Z',
  }
}

function checksOf(text: string) {
  return checkBundle(bundleFrom('ui', entriesFromUiBundle(text))).checks
}

test('a bundle built from chain state passes every bundle check', () => {
  const bundle = buildUiBundle(scenario())
  assert.equal(bundle.format, UI_BUNDLE_FORMAT)
  assert.equal(bundle.signed_via, 'web-ui')
  const checks = checksOf(JSON.stringify(bundle))
  const failed = checks.filter((c) => c.status === 'FAIL')
  assert.deepEqual(
    failed.map((c) => `${c.id}: ${c.detail}`),
    [],
  )
  for (const id of [
    'checksums',
    'manifest.fields',
    'manifest.network_id',
    'data_class',
    'invoices.ids',
    'plan.hash',
    'plan.lines',
    'plan.balance',
    'residuals',
    'receipt.totals',
    'receipt.digest',
    'token.movements',
    'solvency',
    'funding',
  ]) {
    assert.equal(checks.find((c) => c.id === id)?.status, 'PASS', id)
  }
})

test('the manifest records that the plan was signed in the web UI and by which wallet', () => {
  const manifest = JSON.parse(buildUiBundle(scenario()).files['manifest.json'])
  assert.equal(manifest.signed_via, 'web-ui')
  assert.equal(manifest.wallet, 'Test wallet')
  assert.equal(manifest.data_class, 'synthetic')
  assert.equal(manifest.share, 'private')
})

test('a changed byte in any file is caught by the checksums', () => {
  const bundle = buildUiBundle(scenario())
  const tampered = { ...bundle, files: { ...bundle.files, 'after.json': bundle.files['after.json'].replace('"remaining": "0"', '"remaining": "1"') } }
  const checks = checksOf(JSON.stringify(tampered))
  assert.equal(checks.find((c) => c.id === 'checksums')?.status, 'FAIL')
})

test('an unknown reference refuses the export instead of writing a bundle', () => {
  const s = scenario()
  s.before.invoices[0].reference = null
  s.after.invoices[0].reference = null
  assert.throws(() => buildUiBundle(s), /not known in this browser/)
})

test('a reference that does not produce the invoice ID refuses the export', () => {
  const s = scenario()
  s.before.invoices[0].reference = 'WRONG-REF'
  assert.throws(() => buildUiBundle(s), /label is wrong/)
})

test('a plan that does not hash to the chain hash refuses the export', () => {
  const s = scenario()
  s.plan.hash = 'ff'.repeat(32)
  assert.throws(() => buildUiBundle(s), /plan hash/)
})

test('an unsettled plan cannot be exported', () => {
  const s = scenario()
  s.plan.status = 'Open'
  assert.throws(() => buildUiBundle(s), /Only a settled plan/)
})

test('a balance that was not read refuses the export', () => {
  const s = scenario()
  delete s.before.tokenBalances[B]
  assert.throws(() => buildUiBundle(s), /Token balance for W2 was not read/)
})

test('bundle files reject path tricks and foreign formats', () => {
  assert.throws(() => entriesFromUiBundle(JSON.stringify({ format: UI_BUNDLE_FORMAT, files: { '../x.json': '{}' } })), /not allowed/)
  assert.throws(() => entriesFromUiBundle(JSON.stringify({ format: 'other', files: {} })), /Not a FlowNet UI bundle/)
  assert.throws(() => entriesFromUiBundle('not json'), /Not a JSON/)
  assert.equal(isUiBundleText(JSON.stringify({ format: UI_BUNDLE_FORMAT, files: {} })), true)
  assert.equal(isUiBundleText('{}'), false)
})

test('the verifier reads an exported bundle file offline and says VERIFIED_LOCAL', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fn-ui-'))
  const file = path.join(dir, 'flownet-ui-bundle.json')
  writeFileSync(file, JSON.stringify(buildUiBundle(scenario()), null, 2))
  const v = await verify(file, { offline: true })
  assert.deepEqual(
    v.checks.filter((c) => c.status === 'FAIL').map((c) => c.id),
    [],
  )
  assert.equal(v.label, 'VERIFIED_LOCAL')
  assert.equal(v.exit, 0)
})
