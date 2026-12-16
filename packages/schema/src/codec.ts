/** ScVal encoders/decoders for the FlowNet contract interface. */
import { Buffer } from 'buffer'
import { Address, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'

import { fromHex, toHex, type PlanLine } from './hashing.ts'
import { INVOICE_STATUS, PLAN_STATUS, type InvoiceView, type PlanStatusName } from './model.ts'

export const sc = {
  address: (s: string) => new Address(s).toScVal(),
  bytes32: (h: string) => xdr.ScVal.scvBytes(Buffer.from(fromHex(h, 32))),
  i128: (v: bigint) => nativeToScVal(v, { type: 'i128' }),
  u64: (v: bigint) => nativeToScVal(v, { type: 'u64' }),
  bool: (v: boolean) => xdr.ScVal.scvBool(v),
  vec: (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items),
  /** contracttype PlanLine = map with symbol keys in sorted order. */
  planLine: (l: PlanLine) =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('applied'), val: nativeToScVal(l.applied, { type: 'i128' }) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('expected_version'), val: nativeToScVal(l.expectedVersion, { type: 'u64' }) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('invoice_id'), val: xdr.ScVal.scvBytes(Buffer.from(fromHex(l.invoiceId, 32))) }),
    ]),
  planLines: (lines: PlanLine[]) => xdr.ScVal.scvVec(lines.map((l) => sc.planLine(l))),
}

type Native = Record<string, unknown>

const big = (v: unknown): bigint => (typeof v === 'bigint' ? v : BigInt(v as number))
const hex = (v: unknown): string => toHex(v as Uint8Array)

export function decode(v: xdr.ScVal): unknown {
  return scValToNative(v)
}

export function invoiceFromNative(id: string, n: Native): InvoiceView {
  return {
    id,
    creditor: n.creditor as string,
    debtor: n.debtor as string,
    face: big(n.face),
    remaining: big(n.remaining),
    dueAt: big(n.due_at),
    partialOk: Boolean(n.partial_ok),
    version: big(n.version),
    status: INVOICE_STATUS[Number(n.status)],
    lockPlan: n.lock_plan == null ? null : hex(n.lock_plan),
  }
}

export interface PlanView {
  hash: string
  proposer: string
  nonce: string
  expiresAt: bigint
  lines: PlanLine[]
  members: string[]
  nets: bigint[]
  reserved: bigint[]
  approvals: number
  status: PlanStatusName
  createdAt: bigint
}

export function planFromNative(hash: string, n: Native): PlanView {
  const lines = (n.lines as Native[]).map((l) => ({
    invoiceId: hex(l.invoice_id),
    expectedVersion: big(l.expected_version),
    applied: big(l.applied),
  }))
  return {
    hash,
    proposer: n.proposer as string,
    nonce: hex(n.nonce),
    expiresAt: big(n.expires_at),
    lines,
    members: n.members as string[],
    nets: (n.nets as unknown[]).map(big),
    reserved: (n.reserved as unknown[]).map(big),
    approvals: Number(n.approvals),
    status: PLAN_STATUS[Number(n.status)],
    createdAt: big(n.created_at),
  }
}

export interface ReceiptView {
  plan: string
  settledAt: bigint
  ledger: number
  totalApplied: bigint
  totalPaid: bigint
  digest: string
}

export function receiptFromNative(n: Native): ReceiptView {
  return {
    plan: hex(n.plan),
    settledAt: big(n.settled_at),
    ledger: Number(n.ledger),
    totalApplied: big(n.total_applied),
    totalPaid: big(n.total_paid),
    digest: hex(n.digest),
  }
}

export interface VaultView {
  available: bigint
  locked: bigint
}

export function vaultFromNative(n: Native): VaultView {
  return { available: big(n.available), locked: big(n.locked) }
}

/** JSON with bigint as decimal strings and byte arrays as hex (spec: money never as number). */
export function toJson(value: unknown, space = 2): string {
  return JSON.stringify(
    value,
    (_k, v) => {
      if (typeof v === 'bigint') return v.toString()
      if (v instanceof Uint8Array) return toHex(v)
      return v
    },
    space,
  )
}
