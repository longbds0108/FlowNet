/**
 * Offline checks for scripted case T20: the RPC answer is lost after the
 * transaction may have reached the network. The hash must be stored before the
 * send, the envelope must be sent once, and the final state must come from
 * getTransaction. A fake client stands in for RPC; no network is used.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Account, Asset, Keypair, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk'

import { submit, toHex, type ChainConfig, type Prepared, type TxClient } from './index.ts'

const cfg: ChainConfig = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  contractId: 'CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ',
}
const kp = Keypair.random()
const noSleep = async () => {}

function prepared(): Prepared {
  const tx = new TransactionBuilder(new Account(kp.publicKey(), '1'), { fee: '100', networkPassphrase: cfg.networkPassphrase })
    .addOperation(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: '1' }))
    .setTimeout(60)
    .build()
  return { tx, hash: toHex(tx.hash()), minResourceFee: '0', fee: '100', simulatedResult: undefined }
}

const signer = async (xdr: string, pass: string) => {
  const t = TransactionBuilder.fromXDR(xdr, pass) as Transaction
  t.sign(kp)
  return t.toXDR()
}

const SUCCESS = { status: 'SUCCESS', ledger: 6265400, createdAt: 1, resultXdr: null, returnValue: undefined }
const NOT_FOUND = { status: 'NOT_FOUND', ledger: 0, createdAt: 0 }

function fake(send: () => Promise<unknown>, lookups: unknown[]) {
  const log: string[] = []
  const client = {
    async sendTransaction() {
      log.push('send')
      return send()
    },
    async getTransaction() {
      log.push('get')
      const next = lookups.shift() ?? NOT_FOUND
      if (next instanceof Error) throw next
      return next
    },
  } as unknown as TxClient
  return { client, log }
}

test('T20: a lost answer after the send is resolved by lookup, with one send only', async () => {
  const order: string[] = []
  const { client, log } = fake(
    async () => {
      throw new Error('socket hang up (injected after the request left)')
    },
    [NOT_FOUND, SUCCESS],
  )
  const res = await submit(cfg, prepared(), signer, (h) => order.push(`stored:${h.length}`), { client, sleep: noSleep })
  assert.equal(res.status, 'SUCCESS')
  assert.deepEqual(order, ['stored:64'], 'the hash was stored before the send')
  assert.deepEqual(log, ['send', 'get', 'get'], 'sent exactly once, then looked up')
  assert.equal(res.hash.length, 64)
})

test('T20: TRY_AGAIN_LATER is never resent; an unknown outcome is reported as UNCONFIRMED with the envelope', async () => {
  const { client, log } = fake(async () => ({ status: 'TRY_AGAIN_LATER' }), [])
  const res = await submit(cfg, prepared(), signer, undefined, { client, sleep: noSleep, budgetMs: 4000 })
  assert.equal(res.status, 'UNCONFIRMED')
  assert.equal(log.filter((x) => x === 'send').length, 1, 'no automatic resend')
  assert.ok(res.envelopeXdr.length > 0, 'the signed envelope is kept for a later lookup')
})

test('T20: failed lookups during polling are retried inside the budget', async () => {
  const { client } = fake(async () => ({ status: 'PENDING' }), [new Error('RPC 503'), new Error('RPC 503'), SUCCESS])
  const res = await submit(cfg, prepared(), signer, undefined, { client, sleep: noSleep })
  assert.equal(res.status, 'SUCCESS')
})

test('T20: a refused envelope (ERROR) is thrown and not polled', async () => {
  const { client, log } = fake(async () => ({ status: 'ERROR' }), [])
  await assert.rejects(submit(cfg, prepared(), signer, undefined, { client, sleep: noSleep }), /sendTransaction ERROR/)
  assert.deepEqual(log, ['send'])
})
