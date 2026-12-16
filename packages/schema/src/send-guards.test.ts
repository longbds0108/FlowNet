/**
 * Offline checks for scripted case T06: wrong network, wrong asset or missing
 * trustline must stop before anything is sent. No network is used. This proves
 * the decision logic, not a Testnet run.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { assertCanSend, evaluatePreflight, trustlineProblems, type ChainConfig } from './rpc.ts'

const cfg: ChainConfig = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  contractId: 'CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ',
}
const asset = { code: 'FUSD', issuer: 'GC4EUOTYZ2HKSCPXZ3XHJREDDZE6PRW2FWNZXL5X3PHANDCC7TMWZW4X' }
const good = { healthStatus: 'healthy', passphrase: cfg.networkPassphrase, protocolVersion: 30 }

test('T06: right network, healthy RPC and protocol 30 pass', () => {
  assert.deepEqual(evaluatePreflight(cfg, good, 30), { ok: true, problems: [] })
})

test('T06: a wallet or RPC on Mainnet is refused before any send', () => {
  const v = evaluatePreflight(cfg, { ...good, passphrase: 'Public Global Stellar Network ; September 2015' }, 30)
  assert.equal(v.ok, false)
  assert.match(v.problems[0], /passphrase mismatch/)
})

test('T06: an unhealthy RPC and a protocol mismatch both block', () => {
  const v = evaluatePreflight(cfg, { ...good, healthStatus: 'unhealthy', protocolVersion: 29 }, 30)
  assert.equal(v.ok, false)
  assert.equal(v.problems.length, 2)
})

test('T06: a missing account, a missing trustline and an unauthorised trustline each block', () => {
  assert.deepEqual(trustlineProblems(asset, { exists: false, trustline: null }), ['account does not exist on Testnet'])
  assert.match(trustlineProblems(asset, { exists: true, trustline: null })[0], /no trustline to FUSD issued by GC4EUOTY/)
  assert.match(
    trustlineProblems(asset, { exists: true, trustline: { balance: '0', limit: '100', authorized: false } })[0],
    /not authorised/,
  )
  assert.deepEqual(trustlineProblems(asset, { exists: true, trustline: { balance: '5', limit: '100', authorized: true } }), [])
})

test('T06: assertCanSend throws with every reason and sends nothing', () => {
  let sent = 0
  const send = () => {
    sent++
  }
  const problems = [...evaluatePreflight(cfg, { ...good, passphrase: 'other' }, 30).problems, ...trustlineProblems(asset, { exists: true, trustline: null })]
  assert.throws(() => {
    assertCanSend(problems)
    send()
  }, /Not sent: passphrase mismatch: other; no trustline to FUSD/)
  assert.equal(sent, 0)
  assert.doesNotThrow(() => assertCanSend([]))
})
