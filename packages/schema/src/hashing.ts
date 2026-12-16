/**
 * Canonical identifiers (spec §5.2), byte-for-byte twins of
 * contracts/flownet/src/hashing.rs. SHA-256 over the XDR of one ScVal Vec.
 */
import { Buffer } from 'buffer'
import { Address, hash, nativeToScVal, xdr } from '@stellar/stellar-sdk'

export const INV_DOMAIN = 'FN/INV/1'
export const PLAN_DOMAIN = 'FN/PLAN/1'
export const RECEIPT_DOMAIN = 'FN/RCPT/1'
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015'

const REF_RE = /^[A-Z0-9._/-]{1,64}$/

export type Hex = string

export function toHex(b: Uint8Array): Hex {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

export function fromHex(h: Hex, expectLen?: number): Uint8Array {
  if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error(`not hex: ${h}`)
  const out = new Uint8Array(h.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16)
  if (expectLen !== undefined && out.length !== expectLen) {
    throw new Error(`expected ${expectLen} bytes, got ${out.length}`)
  }
  return out
}

function buf(b: Uint8Array | string): Buffer {
  return typeof b === 'string' ? Buffer.from(b, 'utf8') : Buffer.from(b)
}

export function sha256(data: Uint8Array | string): Uint8Array {
  return new Uint8Array(hash(buf(data)))
}

export function networkId(passphrase: string): Hex {
  return toHex(sha256(passphrase))
}

const bytesVal = (b: Uint8Array | string) => xdr.ScVal.scvBytes(buf(b))
const addrVal = (strkey: string) => new Address(strkey).toScVal()
const u64Val = (v: bigint) => nativeToScVal(v, { type: 'u64' })
const i128Val = (v: bigint) => nativeToScVal(v, { type: 'i128' })

function hashVec(items: xdr.ScVal[]): Hex {
  return toHex(sha256(xdr.ScVal.scvVec(items).toXDR()))
}

/** Trim, uppercase and validate an invoice reference agreed by both parties. */
export function normalizeReference(reference: string): string {
  const norm = reference.trim().toUpperCase()
  if (!REF_RE.test(norm)) {
    throw new Error(
      norm.length === 0
        ? 'reference: must not be empty'
        : `reference: "${norm}" must match [A-Z0-9._/-]{1,64}`,
    )
  }
  return norm
}

export function refDigest(reference: string): Hex {
  return toHex(sha256(normalizeReference(reference)))
}

/** doc_commitment = SHA-256(salt32 || document bytes). Salt and file stay off-chain. */
export function docCommitment(salt: Uint8Array, document: Uint8Array): Hex {
  if (salt.length !== 32) throw new Error('salt must be 32 bytes')
  const joined = new Uint8Array(32 + document.length)
  joined.set(salt, 0)
  joined.set(document, 32)
  return toHex(sha256(joined))
}

export interface InvoiceIdInput {
  networkId: Hex
  contract: string
  creditor: string
  debtor: string
  refDigest: Hex
}

export function invoiceId(i: InvoiceIdInput): Hex {
  return hashVec([
    bytesVal(INV_DOMAIN),
    bytesVal(fromHex(i.networkId, 32)),
    addrVal(i.contract),
    addrVal(i.creditor),
    addrVal(i.debtor),
    bytesVal(fromHex(i.refDigest, 32)),
  ])
}

export interface PlanLine {
  invoiceId: Hex
  expectedVersion: bigint
  applied: bigint
}

/** Ascending by invoice_id bytes (hex of equal length sorts the same way). */
export function sortLines<T extends { invoiceId: Hex }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => (a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0))
}

/** Same rules the contract enforces before propose (spec §5.2). */
export function checkCanonicalLines(lines: PlanLine[]): string | null {
  if (lines.length === 0) return 'EmptyPlan: a plan needs at least one line'
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].applied <= 0n) return `InvalidAmount: line ${i + 1} applies ${lines[i].applied}`
    if (i > 0) {
      const prev = lines[i - 1].invoiceId.toLowerCase()
      const cur = lines[i].invoiceId.toLowerCase()
      if (cur === prev) return `DuplicateLine: invoice ${cur} appears twice`
      if (cur < prev) return `InvalidOrder: line ${i + 1} is out of order`
    }
  }
  return null
}

export interface PlanHashInput {
  networkId: Hex
  contract: string
  token: string
  proposer: string
  nonce: Hex
  expiresAt: bigint
  lines: PlanLine[]
}

export function linesScVal(lines: PlanLine[]): xdr.ScVal {
  return xdr.ScVal.scvVec(
    lines.map((l) =>
      xdr.ScVal.scvVec([bytesVal(fromHex(l.invoiceId, 32)), u64Val(l.expectedVersion), i128Val(l.applied)]),
    ),
  )
}

export function planHash(p: PlanHashInput): Hex {
  return hashVec([
    bytesVal(PLAN_DOMAIN),
    bytesVal(fromHex(p.networkId, 32)),
    addrVal(p.contract),
    addrVal(p.token),
    addrVal(p.proposer),
    bytesVal(fromHex(p.nonce, 32)),
    u64Val(p.expiresAt),
    linesScVal(p.lines),
  ])
}

export interface OutcomeRow {
  invoiceId: Hex
  applied: bigint
  remainingAfter: bigint
  versionAfter: bigint
}

export interface ReceiptDigestInput {
  plan: Hex
  settledAt: bigint
  totalApplied: bigint
  totalPaid: bigint
  outcome: OutcomeRow[]
}

export function receiptDigest(r: ReceiptDigestInput): Hex {
  return hashVec([
    bytesVal(RECEIPT_DOMAIN),
    bytesVal(fromHex(r.plan, 32)),
    u64Val(r.settledAt),
    i128Val(r.totalApplied),
    i128Val(r.totalPaid),
    xdr.ScVal.scvVec(
      r.outcome.map((o) =>
        xdr.ScVal.scvVec([
          bytesVal(fromHex(o.invoiceId, 32)),
          i128Val(o.applied),
          i128Val(o.remainingAfter),
          u64Val(o.versionAfter),
        ]),
      ),
    ),
  ])
}

export function randomNonce(): Hex {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return toHex(b)
}
