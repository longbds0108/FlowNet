/**
 * Batched reads of contract storage with getLedgerEntries: one request for up
 * to 200 keys, instead of one simulation (plus an account read) per invoice,
 * plan or receipt. The values are the same structs the view functions return.
 *
 * Keys follow the contract's `DataKey` enum (contracts/flownet/src/storage.rs):
 * a tuple variant is Vec[Symbol(name), arg], a unit variant Vec[Symbol(name)];
 * all of them live in persistent storage. The token balance of a contract
 * address lives in the SAC as Vec[Symbol("Balance"), Address].
 */
import { Buffer } from 'buffer'
import { Address, rpc, xdr } from '@stellar/stellar-sdk'

import { fromHex } from './hashing.ts'
import type { ChainConfig } from './rpc.ts'

export const MAX_KEYS_PER_REQUEST = 200

const sym = (s: string) => xdr.ScVal.scvSymbol(s)
const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(fromHex(hex, 32)))

export const dataKey = {
  invoice: (id: string) => xdr.ScVal.scvVec([sym('Invoice'), bytes(id)]),
  plan: (hash: string) => xdr.ScVal.scvVec([sym('Plan'), bytes(hash)]),
  receipt: (hash: string) => xdr.ScVal.scvVec([sym('Receipt'), bytes(hash)]),
  vault: (owner: string) => xdr.ScVal.scvVec([sym('Vault'), new Address(owner).toScVal()]),
  totalLiability: () => xdr.ScVal.scvVec([sym('TotalLiability')]),
  /** Stellar Asset Contract balance of a contract (C…) address. */
  sacBalance: (holder: string) => xdr.ScVal.scvVec([sym('Balance'), new Address(holder).toScVal()]),
}

// The SDK's typings declare enum members as functions; at runtime (17.x) they are values.
const P = xdr.ContractDataDurability.persistent as unknown
const PERSISTENT = (typeof P === 'function' ? (P as () => xdr.ContractDataDurability)() : P) as xdr.ContractDataDurability

export function persistentKey(contract: string, key: xdr.ScVal): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(contract).toScAddress(), key, durability: PERSISTENT }))
}

export const keyId = (k: xdr.LedgerKey) => k.toXDR('base64')

/** The stored ScVal of a contract-data entry. XDR unions are accessor methods in some SDK builds and plain fields in others. */
const field = (o: unknown, name: string): unknown => {
  const v = (o as Record<string, unknown>)[name]
  return typeof v === 'function' ? (v as () => unknown).call(o) : v
}
function contractDataVal(data: xdr.LedgerEntryData): xdr.ScVal {
  return field(field(data, 'contractData'), 'val') as xdr.ScVal
}

export interface EntryRead {
  val: xdr.ScVal
  /** Entry is past its TTL (archived): its value is not current state. */
  archived: boolean
}

export interface EntriesResult {
  /** By keyId. A key that is absent here does not exist in storage. */
  entries: Map<string, EntryRead>
  latestLedger: number
}

/** Reads any number of contract-data keys, MAX_KEYS_PER_REQUEST per request, requests in parallel. */
export async function readEntries(
  cfg: ChainConfig,
  keys: readonly xdr.LedgerKey[],
  get: (keys: xdr.LedgerKey[]) => Promise<rpc.Api.GetLedgerEntriesResponse> = (k) => new rpc.Server(cfg.rpcUrl).getLedgerEntries(...k),
): Promise<EntriesResult> {
  const unique = [...new Map(keys.map((k) => [keyId(k), k])).values()]
  const chunks: xdr.LedgerKey[][] = []
  for (let i = 0; i < unique.length; i += MAX_KEYS_PER_REQUEST) chunks.push(unique.slice(i, i + MAX_KEYS_PER_REQUEST))
  const entries = new Map<string, EntryRead>()
  let latestLedger = 0
  const results = await Promise.all(chunks.map((c) => get(c)))
  for (const r of results) {
    latestLedger = Math.max(latestLedger, r.latestLedger)
    for (const e of r.entries) {
      const live = e.liveUntilLedgerSeq
      entries.set(keyId(e.key), { val: contractDataVal(e.val), archived: live !== undefined && live < r.latestLedger })
    }
  }
  return { entries, latestLedger }
}
