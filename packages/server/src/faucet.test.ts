import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Keypair, TransactionBuilder, Account, Operation, Networks } from '@stellar/stellar-sdk'
import { TESTNET_PASSPHRASE } from '@flownet/schema'

import { actorFromEnv, assertTestnet, CHAIN, MemoryStore, NotTestnet, UpstashStore, type ServerActor } from './core.ts'
import { faucetHandler, runFaucet, type AccountFacts, type FaucetDeps } from './faucet.ts'

const USER = Keypair.random().publicKey()
const issuerKp = Keypair.random()
const ISSUER: ServerActor = { name: 'issuer', address: issuerKp.publicKey(), sign: async (x) => x }

function deps(over: Partial<FaucetDeps> & { facts?: AccountFacts } = {}) {
  const paid: [string, bigint][] = []
  const d: FaucetDeps = {
    env: {},
    store: new MemoryStore(),
    issuer: ISSUER,
    account: async () => over.facts ?? { exists: true, trustline: { balance: '0.0000000', authorized: true } },
    friendbot: async () => 'f'.repeat(64),
    pay: async (_i, to, amount) => {
      paid.push([to, amount])
      return 'a'.repeat(64)
    },
    guard: async () => {},
    ...over,
  }
  return { d, paid }
}

test('tops a trustline holder up to 50 FUSD and returns the hash', async () => {
  const { d, paid } = deps({ facts: { exists: true, trustline: { balance: '12.5000000', authorized: true } } })
  const r = await runFaucet(d, USER, '1.1.1.1')
  assert.equal(r.status, 'sent')
  assert.deepEqual(paid, [[USER, 375_000_000n]])
  if (r.status === 'sent') {
    assert.equal(r.amount, '37.5000000')
    assert.equal(r.tx_hash, 'a'.repeat(64))
  }
})

test('second top-up for the same address within the hour is refused (429)', async () => {
  const { d } = deps()
  await runFaucet(d, USER, '1.1.1.1')
  await assert.rejects(runFaucet(d, USER, '2.2.2.2'), (e: Error & { status?: number }) => e.status === 429)
})

test('second top-up from the same IP for another address is refused', async () => {
  const { d } = deps()
  await runFaucet(d, USER, '9.9.9.9')
  await assert.rejects(runFaucet(d, Keypair.random().publicKey(), '9.9.9.9'), (e: Error & { status?: number }) => e.status === 429)
})

test('the slot frees after an hour', async () => {
  let now = 0
  const store = new MemoryStore(() => now)
  const { d } = deps({ store })
  await runFaucet(d, USER, '1.1.1.1')
  now += 3601_000
  assert.equal((await runFaucet(d, USER, '1.1.1.1')).status, 'sent')
})

test('missing account: Friendbot, then asks for a trustline; no FUSD is sent', async () => {
  const { d, paid } = deps({ facts: { exists: false, trustline: null } })
  const r = await runFaucet(d, USER, '1.1.1.1')
  assert.equal(r.status, 'funded_xlm')
  assert.equal(paid.length, 0)
})

test('no trustline: tells the user to sign changeTrust, sends nothing', async () => {
  const { d, paid } = deps({ facts: { exists: true, trustline: null } })
  const r = await runFaucet(d, USER, '1.1.1.1')
  assert.equal(r.status, 'needs_trustline')
  assert.equal(paid.length, 0)
})

test('already at 50 or more: nothing sent and no slot used', async () => {
  const { d, paid } = deps({ facts: { exists: true, trustline: { balance: '50.0000000', authorized: true } } })
  assert.equal((await runFaucet(d, USER, '1.1.1.1')).status, 'enough')
  assert.equal(paid.length, 0)
})

test('rejects a bad address, a disabled faucet and a missing issuer key', async () => {
  await assert.rejects(runFaucet(deps().d, 'not-an-address', 'x'), /address must be/)
  await assert.rejects(runFaucet(deps({ env: { FAUCET_ENABLED: 'false' } }).d, USER, 'x'), /switched off/)
  await assert.rejects(runFaucet(deps({ issuer: null }).d, USER, 'x'), /no issuer key/)
})

test('the Testnet guard runs before anything else', async () => {
  const { d, paid } = deps({
    guard: async () => {
      throw new NotTestnet('RPC reports another network')
    },
  })
  await assert.rejects(runFaucet(d, USER, 'x'), NotTestnet)
  assert.equal(paid.length, 0)
})

test('assertTestnet refuses a Mainnet passphrase in config or from RPC', async () => {
  await assert.rejects(
    assertTestnet({ ...CHAIN, networkPassphrase: Networks.PUBLIC }, async () => TESTNET_PASSPHRASE),
    NotTestnet,
  )
  await assert.rejects(
    assertTestnet(CHAIN, async () => Networks.PUBLIC),
    NotTestnet,
  )
  await assertTestnet(CHAIN, async () => TESTNET_PASSPHRASE)
})

test('a key is used only if it matches the public key in config, and never signs for Mainnet', async () => {
  const kp = Keypair.random()
  assert.equal(actorFromEnv({}, 'K', 'x', kp.publicKey()), null)
  assert.throws(() => actorFromEnv({ K: kp.secret() }, 'K', 'x', Keypair.random().publicKey()), /expected/)
  assert.throws(() => actorFromEnv({ K: 'nope' }, 'K', 'x', kp.publicKey()), /not a Stellar secret/)
  const a = actorFromEnv({ K: kp.secret() }, 'K', 'x', kp.publicKey())!
  const tx = new TransactionBuilder(new Account(kp.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.PUBLIC })
    .addOperation(Operation.bumpSequence({ bumpTo: '2' }))
    .setTimeout(30)
    .build()
  await assert.rejects(a.sign(tx.toXDR(), Networks.PUBLIC), NotTestnet)
})

test('the HTTP handler answers JSON, 405 for GET and never echoes the env', async () => {
  const { d } = deps({ env: { FLOWNET_ISSUER_SECRET: 'SSECRET' } })
  const h = faucetHandler(d)
  assert.equal((await h(new Request('http://x/api/faucet'))).status, 405)
  const res = await h(
    new Request('http://x/api/faucet', { method: 'POST', body: JSON.stringify({ address: USER }), headers: { 'x-forwarded-for': '3.3.3.3' } }),
  )
  assert.equal(res.status, 200)
  const text = await res.text()
  assert.ok(!text.includes('SSECRET'))
  assert.equal(JSON.parse(text).status, 'sent')
})

test('Upstash store: SET NX EX, then TTL when taken', async () => {
  const calls: unknown[] = []
  const answers = ['OK', null, 1800]
  const fake = (async (_u: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify({ result: answers.shift() }))
  }) as unknown as typeof fetch
  const s = new UpstashStore('https://kv.example', 'token', fake)
  assert.deepEqual(await s.take('k', 3600), { ok: true, retryAfter: 0 })
  assert.deepEqual(await s.take('k', 3600), { ok: false, retryAfter: 1800 })
  assert.deepEqual(calls[0], ['SET', 'k', '1', 'EX', 3600, 'NX'])
})
