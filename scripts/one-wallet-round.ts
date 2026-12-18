/**
 * One-wallet round on Testnet, end to end, through the same handlers the
 * Vercel functions run (packages/server). Proves that a judge with a single
 * new wallet can finish: faucet → sample cycle → accept → bill C → deposit →
 * propose → approve → settle → receipt.
 *
 *   node scripts/one-wallet-round.ts
 *
 * The "user" is a fresh random keypair held in memory for this run only (it
 * stands in for the judge's wallet; its secret is never printed or saved).
 * The issuer, B and C keys come from the Stellar CLI keystore (fn-issuer,
 * fn-b, fn-c) into process memory, exactly as Vercel env vars would.
 *
 * Writes evidence/ui-bot/<UTC>/round.json and the audit log as JSONL. This is
 * a scripted run, not a browser run; the UI run stays a human task.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import {
  decode,
  demoInvoiceId,
  demoReference,
  docCommitment,
  formatAmount,
  invoiceFromNative,
  planFromNative,
  planHash,
  prepare,
  prepareClassic,
  randomNonce,
  read,
  receiptFromNative,
  refDigest,
  sc,
  solve,
  sortLines,
  submit,
  toJson,
  UNIT,
  type InvoiceView,
  type Signer,
} from '@flownet/schema'

import { route } from '../packages/server/src/routes.ts'
import { chainConfig, gitSha, loadDeployment, ROOT } from './lib/env.ts'

const d = loadDeployment()
const cfg = chainConfig(d)
const stamp = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z')
const OUT = path.join(ROOT, 'evidence/ui-bot', stamp)
mkdirSync(OUT, { recursive: true })

const secret = (id: string) => execFileSync('stellar', ['keys', 'secret', id], { encoding: 'utf8' }).trim()
const env: Record<string, string> = {
  FLOWNET_ISSUER_SECRET: secret('fn-issuer'),
  FLOWNET_DEMO_B_SECRET: secret('fn-b'),
  FLOWNET_DEMO_C_SECRET: secret('fn-c'),
  FLOWNET_AUDIT_DIR: OUT,
}

const userKp = Keypair.random()
const user = userKp.publicKey()
const sign: Signer = async (xdr, pass) => {
  const tx = TransactionBuilder.fromXDR(xdr, pass)
  tx.sign(userKp)
  return tx.toXDR()
}
const steps: { step: string; tx_hash?: string; detail?: unknown }[] = []
const log = (step: string, tx_hash?: string, detail?: unknown) => {
  steps.push({ step, tx_hash, detail })
  console.log(`${step.padEnd(34)} ${tx_hash ?? ''}`)
}

async function api(name: 'faucet' | 'counterparty', body: unknown) {
  const res = await route(
    name,
    env,
  )(new Request(`http://local/api/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': '127.0.0.1' } }))
  const json = (await res.json()) as Record<string, unknown>
  if (!res.ok) throw new Error(`/api/${name} ${res.status}: ${json.error}`)
  return json
}

async function userCall(method: string, args: Parameters<typeof prepare>[3]) {
  const p = await prepare(cfg, user, method, args)
  const r = await submit(cfg, p, sign, undefined, { budgetMs: 30_000 })
  if (r.status !== 'SUCCESS') throw new Error(`${method}: ${r.status} ${r.hash}`)
  return r
}

const getInvoice = async (id: string): Promise<InvoiceView> =>
  invoiceFromNative(id, decode(await read(cfg, d.reader_account, 'get_invoice', [sc.bytes32(id)])) as Record<string, unknown>)

// 1. Faucet: Friendbot, then the user's own trustline, then 50 FUSD.
const f1 = await api('faucet', { address: user })
log('faucet: friendbot', f1.friendbot_tx as string)
{
  const op = Operation.changeTrust({ asset: new Asset(d.asset.code, d.asset.issuer) })
  const r = await submit(cfg, await prepareClassic(cfg, user, op), sign, undefined, { budgetMs: 30_000 })
  log('user: FUSD trustline', r.hash)
}
await new Promise((r) => setTimeout(r, 1500)) // the faucet reads Horizon, which trails RPC by a moment
const f2 = await api('faucet', { address: user })
log(`faucet: ${f2.status} ${f2.amount ?? ''}`, f2.tx_hash as string)

// 2. Sample cycle from the demo counterparties.
const seeded = (await api('counterparty', { action: 'seed', address: user })) as {
  round: number
  invoices: Record<'UB' | 'BC' | 'CU', { id: string; reference: string }>
  transactions: { action: string; tx_hash: string }[]
}
for (const t of seeded.transactions) log(`counterparty: ${t.action}`, t.tx_hash)
const parties = { user, B: d.demo_wallets.B, C: d.demo_wallets.C }
const D = { networkId: d.network_id, contract: d.flownet_contract_id }
const ids = { UB: seeded.invoices.UB.id, BC: seeded.invoices.BC.id, CU: demoInvoiceId(D, parties, seeded.round, 'CU') }

// 3. The user accepts B's invoice, bills C 7 and asks C to accept.
log('user: accept UB', (await userCall('respond_invoice', [sc.bytes32(ids.UB), sc.bool(true)])).hash)
{
  const dueAt = BigInt(Math.floor(Date.now() / 1000)) - 120n
  const reference = demoReference(user, seeded.round, 'CU')
  const commitment = docCommitment(crypto.getRandomValues(new Uint8Array(32)), new TextEncoder().encode(`${reference},synthetic demo invoice`))
  const r = await userCall('create_invoice', [
    sc.address(user),
    sc.address(d.demo_wallets.C),
    sc.bytes32(refDigest(reference)),
    sc.bytes32(commitment),
    sc.i128(7n * UNIT),
    sc.u64(dueAt),
    sc.bool(true),
  ])
  log('user: bill C 7 (CU)', r.hash)
}
const accepted = await api('counterparty', { action: 'respond', invoice: ids.CU })
log('counterparty: C accepts CU', accepted.tx_hash as string)

// 4. Plan from the same solver the app uses; the user funds what it needs.
const rows = await Promise.all([ids.UB, ids.BC, ids.CU].map(getInvoice))
const need = solve(
  rows.map((i) => [i.debtor, i.creditor, i.remaining] as const),
  { [user]: 1000n * UNIT, [parties.B]: 0n, [parties.C]: 0n },
).netDebit[user]
log(`user: deposit ${formatAmount(need)}`, (await userCall('deposit', [sc.address(user), sc.i128(need)])).hash)
const sol = solve(
  rows.map((i) => [i.debtor, i.creditor, i.remaining] as const),
  { [user]: need, [parties.B]: 0n, [parties.C]: 0n },
)
const lines = sortLines(rows.map((i, k) => ({ invoiceId: i.id, expectedVersion: i.version, applied: sol.applied[k] })).filter((l) => l.applied > 0n))
const nonce = randomNonce()
const expiresAt = BigInt(Math.floor(Date.now() / 1000)) + 1800n
const hash = planHash({ networkId: d.network_id, contract: d.flownet_contract_id, token: d.expected_sac_id, proposer: user, nonce, expiresAt, lines })
log('user: propose', (await userCall('propose', [sc.address(user), sc.bytes32(nonce), sc.planLines(lines), sc.u64(expiresAt)])).hash, { plan: hash })

// 5. Approvals: the user, then B and C through the counterparty review.
log('user: approve', (await userCall('approve', [sc.bytes32(hash), sc.address(user)])).hash)
const approved = (await api('counterparty', { action: 'approve', plan: hash })) as {
  results: { wallet: string; match?: string; steps?: { action: string; tx_hash: string }[] }[]
}
for (const r of approved.results) for (const s of r.steps ?? []) log(`counterparty: ${s.action} (${r.match})`, s.tx_hash)

// 6. The user settles. The counterparty never does.
const settled = await userCall('settle', [sc.bytes32(hash)])
log('user: settle', settled.hash)
const plan = planFromNative(hash, decode(await read(cfg, d.reader_account, 'get_plan', [sc.bytes32(hash)])) as Record<string, unknown>)
const receipt = receiptFromNative(decode(await read(cfg, d.reader_account, 'get_receipt', [sc.bytes32(hash)])) as Record<string, unknown>)
const after = await Promise.all([ids.UB, ids.BC, ids.CU].map(getInvoice))

writeFileSync(
  path.join(OUT, 'round.json'),
  toJson({
    kind: 'one-wallet round (scripted, through packages/server handlers)',
    note: 'The user is a fresh Testnet keypair standing in for a judge wallet. Not a browser run.',
    network_passphrase: d.network_passphrase,
    contract: d.flownet_contract_id,
    git: gitSha(),
    run_at_utc: new Date().toISOString(),
    user,
    counterparties: { B: parties.B, C: parties.C },
    round: seeded.round,
    invoices: { UB: ids.UB, BC: ids.BC, CU: ids.CU },
    plan: { hash, status: plan.status, lines: plan.lines, members: plan.members, nets: plan.nets },
    receipt,
    invoices_after: after.map((i) => ({ id: i.id, status: i.status, remaining: i.remaining })),
    steps,
  }),
)
console.log(`\nplan ${hash} ${plan.status}; receipt total_applied ${formatAmount(receipt.totalApplied)}; evidence ${path.relative(ROOT, OUT)}`)
