/**
 * Browser-exported evidence bundle, format `flownet-ui-bundle/1`.
 *
 * One JSON file carries the same files as an evidence directory (manifest.json,
 * plan.json, invoices.json, before.json, after.json, SHA256SUMS), so the verifier
 * CLI and /verify check it with exactly the same checks. The builder recomputes
 * every hash it can (invoice IDs, plan hash, receipt digest) before it writes
 * anything, and refuses inputs that would not match the chain.
 *
 * `signed_via` is "web-ui": the plan was signed in a browser wallet, not by a script.
 */
import { invoiceId, networkId, planHash, receiptDigest, refDigest, sha256, toHex } from '@flownet/schema'

export const UI_BUNDLE_FORMAT = 'flownet-ui-bundle/1'

export interface UiInvoiceState {
  id: string
  /** Null when this browser has no label for the invoice: the builder then refuses. */
  reference: string | null
  creditor: string
  debtor: string
  face: string
  remaining: string
  version: string
  status: string
  partialOk: boolean
}

/** Chain state read by the browser. Keys are Stellar addresses (and the contract ID for token balances). */
export interface UiSnapshot {
  readAtUtc: string
  invoices: UiInvoiceState[]
  vaults: Record<string, { available: string; locked: string }>
  tokenBalances: Record<string, string>
  totalLiability: string
  surplus: string
}

export interface UiReceipt {
  settledAt: string
  ledger: number
  totalApplied: string
  totalPaid: string
  digest: string
}

export interface UiLine {
  invoiceId: string
  expectedVersion: string
  applied: string
}

export interface UiBundleInput {
  networkPassphrase: string
  contractId: string
  token: string
  /** Name of the wallet that exported the bundle, or null if unknown. Public information only. */
  walletName: string | null
  plan: {
    hash: string
    proposer: string
    nonce: string
    expiresAt: string
    status: string
    lines: UiLine[]
    /** Plan members in the order the contract stores them. Wallets are named W1, W2, … in this order. */
    members: string[]
  }
  before: UiSnapshot
  after: UiSnapshot
  receipt: UiReceipt
  /** ISO time of the export. */
  exportedAtUtc: string
  /** "public" lets scripts/publish-evidence.ts publish the bundle. Default "private". */
  share?: 'public' | 'private'
}

export interface UiBundle {
  format: typeof UI_BUNDLE_FORMAT
  signed_via: 'web-ui'
  files: Record<string, string>
}

const big = (v: string) => BigInt(v)

/** Builds the bundle or throws a message that says what to fix. Never writes a bundle that disagrees with the chain. */
export function buildUiBundle(input: UiBundleInput): UiBundle {
  const { plan, before, after, receipt } = input
  const netId = networkId(input.networkPassphrase)
  if (plan.status !== 'Settled') throw new Error('Only a settled plan can be exported.')

  // Wallet names: W1, W2, … in plan-member order. Invoice parties must be members.
  const names = new Map<string, string>()
  const wallets: Record<string, string> = {}
  plan.members.forEach((address, i) => {
    names.set(address, `W${i + 1}`)
    wallets[`W${i + 1}`] = address
  })
  const nameOf = (address: string): string => {
    const n = names.get(address)
    if (!n) throw new Error(`Address ${address.slice(0, 8)}… is not a member of this plan.`)
    return n
  }

  // Line invoices, read from the state before settlement and the state after.
  const lineRows = plan.lines.map((l) => {
    const b = before.invoices.find((i) => i.id === l.invoiceId)
    const a = after.invoices.find((i) => i.id === l.invoiceId)
    if (!b || !a) throw new Error(`Invoice ${l.invoiceId.slice(0, 8)}… is missing from the before or after state.`)
    if (!b.reference)
      throw new Error(
        `The reference for invoice ${l.invoiceId.slice(0, 8)}… is not known in this browser. Label the invoice on the Invoices page, then export again.`,
      )
    const rd = refDigest(b.reference)
    const recomputed = invoiceId({ networkId: netId, contract: input.contractId, creditor: b.creditor, debtor: b.debtor, refDigest: rd })
    if (recomputed !== l.invoiceId) throw new Error(`The reference "${b.reference}" does not produce invoice ${l.invoiceId.slice(0, 8)}…. The label is wrong.`)
    return { line: l, b, a, rd }
  })

  // Plan hash from the chain's own fields.
  const proposer = plan.proposer
  const lines = plan.lines.map((l) => ({ invoiceId: l.invoiceId, expectedVersion: big(l.expectedVersion), applied: big(l.applied) }))
  const h = planHash({ networkId: netId, contract: input.contractId, token: input.token, proposer, nonce: plan.nonce, expiresAt: big(plan.expiresAt), lines })
  if (h !== plan.hash) throw new Error(`Recomputed plan hash ${h.slice(0, 12)}… does not match ${plan.hash.slice(0, 12)}….`)

  // Net positions and receipt digest, from the raw lines.
  const net = new Map<string, bigint>()
  let G = 0n
  for (const { line, b } of lineRows) {
    const applied = big(line.applied)
    G += applied
    net.set(b.debtor, (net.get(b.debtor) ?? 0n) + applied)
    net.set(b.creditor, (net.get(b.creditor) ?? 0n) - applied)
  }
  let L = 0n
  for (const n of net.values()) if (n > 0n) L += n
  const digest = receiptDigest({
    plan: plan.hash,
    settledAt: big(receipt.settledAt),
    totalApplied: G,
    totalPaid: L,
    outcome: lineRows.map(({ line, a }) => ({
      invoiceId: line.invoiceId,
      applied: big(line.applied),
      remainingAfter: big(a.remaining),
      versionAfter: big(a.version),
    })),
  })
  if (digest !== receipt.digest) throw new Error('Recomputed receipt digest does not match the chain receipt.')
  if (big(receipt.totalApplied) !== G || big(receipt.totalPaid) !== L) throw new Error('Receipt totals do not match the settled lines.')

  const snapshotFor = (s: UiSnapshot) => {
    const token: Record<string, string> = {}
    const vaults: Record<string, { available: string; locked: string }> = {}
    for (const address of plan.members) {
      const n = nameOf(address)
      const bal = s.tokenBalances[address]
      if (bal === undefined) throw new Error(`Token balance for ${n} was not read.`)
      token[n] = bal
      const v = s.vaults[address]
      if (v) vaults[n] = v
    }
    const contractBal = s.tokenBalances[input.contractId]
    if (contractBal === undefined) throw new Error('The contract token balance was not read.')
    token.contract = contractBal
    return { token, vaults }
  }
  const beforeTok = snapshotFor(before)
  const afterTok = snapshotFor(after)

  const share = input.share ?? 'private'
  const utc = input.exportedAtUtc
  const compact = utc.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const shortHash = plan.hash.slice(0, 12)
  const manifest = {
    data_class: 'synthetic',
    share,
    schema_version: 1,
    run_id: `web-ui-${shortHash}-${compact}`,
    epoch: `${utc.slice(0, 10)}-p30-L${receipt.ledger}`,
    utc,
    network_id: netId,
    network_passphrase: input.networkPassphrase,
    contract_id: input.contractId,
    token: input.token,
    asset: { code: 'FUSD', decimals: 7, simulated: true, label: 'FUSD · simulated test asset' },
    plan_hash: plan.hash,
    source: 'testnet',
    signed_via: 'web-ui',
    wallet: input.walletName ?? 'unknown',
    scenario: 'Exported from the FlowNet web app after settlement',
  }

  const invoicesFile = {
    data_class: 'synthetic',
    share,
    wallets,
    invoices: lineRows.map(({ b, rd }) => ({
      reference: b.reference,
      ref_digest: rd,
      invoice_id: b.id,
      creditor: nameOf(b.creditor),
      debtor: nameOf(b.debtor),
      face: b.face,
      partial_ok: b.partialOk,
    })),
  }

  const planFile = {
    data_class: 'synthetic',
    share,
    plan_hash: plan.hash,
    proposer,
    nonce: plan.nonce,
    expires_at: plan.expiresAt,
    lines: plan.lines,
    members: plan.members.map((address) => ({ wallet: nameOf(address), address })),
    status: plan.status,
  }

  const stateFile = (s: UiSnapshot, t: ReturnType<typeof snapshotFor>, extra: Record<string, unknown>) => ({
    data_class: 'synthetic',
    share,
    read_at_utc: s.readAtUtc,
    note: extra.note,
    invoices: lineRows.map(({ b, a }) => {
      const src = extra.after ? a : b
      return {
        reference: b.reference,
        id: b.id,
        creditor: b.creditor,
        debtor: b.debtor,
        face: b.face,
        remaining: src.remaining,
        version: src.version,
        status: src.status,
        partialOk: b.partialOk,
      }
    }),
    vaults: t.vaults,
    token_balances: t.token,
    total_liability: s.totalLiability,
    surplus: s.surplus,
    ...(extra.after ? { plan_status: plan.status, receipt } : {}),
  })

  const files: Record<string, string> = {
    'manifest.json': jsonFile(manifest),
    'plan.json': jsonFile(planFile),
    'invoices.json': jsonFile(invoicesFile),
    'before.json': jsonFile(stateFile(before, beforeTok, { note: 'Read in this browser immediately before the Settle transaction was sent.', after: false })),
    'after.json': jsonFile(stateFile(after, afterTok, { note: 'Read in this browser when the bundle was exported.', after: true })),
  }
  const enc = new TextEncoder()
  const sums = Object.keys(files)
    .sort()
    .map((name) => `${toHex(sha256(enc.encode(files[name])))} ${name}`)
    .join('\n')
  files['SHA256SUMS'] = sums + '\n'
  return { format: UI_BUNDLE_FORMAT, signed_via: 'web-ui', files }
}

function jsonFile(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n'
}

/** Reads a bundle file into the same (name, bytes) entries an evidence directory gives. */
export function entriesFromUiBundle(text: string): [string, Uint8Array][] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Not a JSON file.')
  }
  const j = parsed as { format?: unknown; files?: unknown }
  if (j.format !== UI_BUNDLE_FORMAT || !j.files || typeof j.files !== 'object')
    throw new Error(`Not a FlowNet UI bundle (expected format ${UI_BUNDLE_FORMAT}).`)
  const enc = new TextEncoder()
  return Object.entries(j.files as Record<string, unknown>).map(([name, body]) => {
    if (typeof body !== 'string') throw new Error(`File ${name} must be a string.`)
    if (name.includes('/') || name.includes('\\') || name.includes('..')) throw new Error(`File name ${name} is not allowed.`)
    return [name, enc.encode(body)]
  })
}

export function isUiBundleText(text: string): boolean {
  try {
    return (JSON.parse(text) as { format?: unknown }).format === UI_BUNDLE_FORMAT
  } catch {
    return false
  }
}
