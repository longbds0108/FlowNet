import assert from 'node:assert/strict'
import test from 'node:test'
import { rpc, xdr } from '@stellar/stellar-sdk'

import { MAX_KEYS_PER_REQUEST, dataKey, keyId, persistentKey, readEntries } from './entries.ts'

const CONTRACT = 'CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ'
/** Union arms are methods in some SDK builds and plain fields in others. */
const f = (o: any, name: string): any => (typeof o[name] === 'function' ? o[name]() : o[name])
const id = (n: number) => n.toString(16).padStart(64, '0')

/** A getLedgerEntries stand-in: every key with an even index exists, with val = U32(index). */
function fakeRpc(latest: number, liveUntil: (i: number) => number, all: xdr.LedgerKey[]) {
  const index = new Map(all.map((k, i) => [keyId(k), i]))
  const calls: number[] = []
  const get = async (keys: xdr.LedgerKey[]): Promise<rpc.Api.GetLedgerEntriesResponse> => {
    calls.push(keys.length)
    const entries = keys
      .map((key) => ({ key, i: index.get(keyId(key))! }))
      .filter(({ i }) => i % 2 === 0)
      .map(({ key, i }) => {
        const cd = f(key, 'contractData')
        const val = xdr.LedgerEntryData.contractData(
          new xdr.ContractDataEntry({
            ext: xdr.ExtensionPoint.v0(),
            contract: f(cd, 'contract'),
            key: f(cd, 'key'),
            durability: f(cd, 'durability'),
            val: xdr.ScVal.scvU32(i),
          }),
        )
        return { key, val, lastModifiedLedgerSeq: 1, liveUntilLedgerSeq: liveUntil(i) }
      })
    return { entries, latestLedger: latest }
  }
  return { get, calls }
}

test('readEntries batches 200 keys per request, drops duplicates and reports absent keys as missing', async () => {
  const keys = Array.from({ length: 450 }, (_, i) => persistentKey(CONTRACT, dataKey.invoice(id(i))))
  const { get, calls } = fakeRpc(1000, () => 2000, keys)
  const r = await readEntries({ rpcUrl: 'unused', networkPassphrase: 'x', contractId: CONTRACT }, [...keys, keys[0], keys[1]], get)
  assert.deepEqual(
    calls.sort((a, b) => b - a),
    [MAX_KEYS_PER_REQUEST, MAX_KEYS_PER_REQUEST, 50],
  )
  assert.equal(r.latestLedger, 1000)
  assert.equal(r.entries.size, 225)
  assert.equal(f(r.entries.get(keyId(keys[4]))!.val, 'u32'), 4)
  assert.equal(r.entries.has(keyId(keys[5])), false)
})

test('readEntries marks entries past their TTL as archived', async () => {
  const keys = [dataKey.plan(id(1)), dataKey.receipt(id(1)), dataKey.totalLiability()].map((k) => persistentKey(CONTRACT, k))
  const { get } = fakeRpc(1000, (i) => (i === 0 ? 999 : 1000), keys)
  const r = await readEntries({ rpcUrl: 'unused', networkPassphrase: 'x', contractId: CONTRACT }, keys, get)
  assert.equal(r.entries.get(keyId(keys[0]))?.archived, true)
  assert.equal(r.entries.get(keyId(keys[2]))?.archived, false)
})

test('storage keys follow the contract DataKey layout', () => {
  const k = dataKey.vault('GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K')
  assert.equal(String(f(f(k, 'vec')[0], 'sym')), 'Vault')
  assert.equal(f(dataKey.totalLiability(), 'vec').length, 1)
  assert.equal(f(dataKey.invoice(id(7)), 'vec')[1].type, 'scvBytes')
  assert.equal(f(f(persistentKey(CONTRACT, k), 'contractData'), 'durability').name, 'persistent')
})
