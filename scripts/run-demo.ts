/**
 * Runs one FlowNet scenario on Stellar Testnet with test wallets and writes an
 * evidence bundle to evidence/<epoch>/<run_id>/.
 *
 *   node scripts/run-demo.ts canonical   # 10/8/7, A funds 1  -> 23/25, C receives 1 (T10) + group D/E left pending (T18)
 *   node scripts/run-demo.ts zero        # A funds 0          -> 21/25, no token transfer (T11)
 *   node scripts/run-demo.ts full        # A funds 3          -> 25/25, B gets 2, C gets 1 (T12)
 *   node scripts/run-demo.ts t27         # A deposits 3, plan budget 1 -> 2 stays available (T27)
 *   node scripts/run-demo.ts cancel      # lock, refused withdraw, cancel, withdraw (T07)
 *   node scripts/run-demo.ts expire      # lock, wait for expiry, anyone expires, withdraw (T16, T19)
 *
 * Every refused action is checked by simulation only: nothing is sent and no
 * transaction hash is invented for it.
 */
import { createHash, randomBytes } from 'node:crypto'

import {
  checkCanonicalLines,
  decode,
  docCommitment,
  formatAmount,
  invoiceId,
  planHash,
  preflight,
  randomNonce,
  receiptDigest,
  refDigest,
  sc,
  sortLines,
  UNIT,
  type InvoiceView,
  type PlanLine,
} from '@flownet/schema'

import { actor, chainConfig, gitSha, loadDeployment, type Actor } from './lib/env.ts'
import { Bundle } from './lib/evidence.ts'
import { FlowNet } from './lib/flownet.ts'
import { solve, type SolverOutput } from './lib/solver.ts'

type Scenario = 'canonical' | 'zero' | 'full' | 't27' | 'cancel' | 'expire'
const SCENARIOS: Record<Scenario, { deposit: bigint; budget: bigint; title: string; tcodes: string[] }> = {
  canonical: { deposit: UNIT, budget: UNIT, title: '10/8/7, A funds 1 FUSD', tcodes: ['T10', 'T08', 'T09', 'T15', 'T18'] },
  zero: { deposit: 0n, budget: 0n, title: '10/8/7, nobody funds', tcodes: ['T11'] },
  full: { deposit: 3n * UNIT, budget: 3n * UNIT, title: '10/8/7, A funds 3 FUSD', tcodes: ['T12'] },
  t27: { deposit: 3n * UNIT, budget: UNIT, title: 'A deposits 3 FUSD, approves a plan using 1', tcodes: ['T27'] },
  cancel: { deposit: UNIT, budget: UNIT, title: 'Locked funds, refused withdraw, cancel, withdraw', tcodes: ['T07'] },
  expire: { deposit: UNIT, budget: UNIT, title: 'Locked funds released by expire without any server', tcodes: ['T16', 'T19'] },
}

const scenario = (process.argv[2] ?? 'canonical') as Scenario
if (!(scenario in SCENARIOS)) {
  console.error(`unknown scenario ${scenario}; use one of ${Object.keys(SCENARIOS).join(', ')}`)
  process.exit(1)
}
const S = SCENARIOS[scenario]
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nowSec = () => BigInt(Math.floor(Date.now() / 1000))
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

const d = loadDeployment()
const cfg = chainConfig(d)
const A = actor('fn-a', 'A')
const B = actor('fn-b', 'B')
const C = actor('fn-c', 'C')
const D = actor('fn-d', 'D')
const E = actor('fn-e', 'E')
const alias = new Map([A, B, C, D, E].map((x) => [x.address, x.name]))
const fn = new FlowNet(d, cfg, A.address)

const utc = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z')
const runId = `${scenario}-${utc}`
const tag = `R${utc.slice(2, 13)}${scenario.slice(0, 2).toUpperCase()}` // unique reference prefix per run

interface Created {
  reference: string
  id: string
  creditor: Actor
  debtor: Actor
  face: bigint
  commitment: string
}

async function createInvoices(rows: [string, Actor, Actor, bigint][]): Promise<Created[]> {
  const out: Created[] = []
  const dueAt = nowSec() - 120n
  for (const [ref, creditor, debtor, face] of rows) {
    const reference = `${tag}-${ref}`
    const digest = refDigest(reference)
    // Commitment to the normalised record both parties hold; the salt stays with them.
    const record = `${reference},${debtor.name},${creditor.name},${formatAmount(face)},${d.asset.code},${dueAt},true`
    const commitment = docCommitment(new Uint8Array(randomBytes(32)), new TextEncoder().encode(record))
    const local = invoiceId({ networkId: d.network_id, contract: d.flownet_contract_id, creditor: creditor.address, debtor: debtor.address, refDigest: digest })
    const ret = await fn.call(
      creditor,
      'create_invoice',
      [sc.address(creditor.address), sc.address(debtor.address), sc.bytes32(digest), sc.bytes32(commitment), sc.i128(face), sc.u64(dueAt), sc.bool(true)],
      `create ${reference} (${creditor.name})`,
    )
    const onchain = ret ? Buffer.from(decode(ret) as Uint8Array).toString('hex') : ''
    if (onchain !== local) throw new Error(`invoice id mismatch for ${reference}: local ${local} chain ${onchain}`)
    out.push({ reference, id: local, creditor, debtor, face, commitment })
  }
  for (const inv of out) {
    await fn.call(inv.debtor, 'respond_invoice', [sc.bytes32(inv.id), sc.bool(true)], `accept ${inv.reference} (${inv.debtor.name})`)
  }
  return out
}

async function snapshot(invoices: Created[], wallets: Actor[]) {
  const inv: Record<string, unknown>[] = []
  for (const c of invoices) {
    const v = await fn.invoice(c.id)
    inv.push({ reference: c.reference, ...(v ?? { id: c.id, status: 'Unknown' }) })
  }
  const vaults: Record<string, unknown> = {}
  const balances: Record<string, string> = {}
  for (const w of wallets) {
    vaults[w.name] = await fn.vault(w.address)
    balances[w.name] = (await fn.tokenBalance(w.address)).toString()
  }
  balances.contract = (await fn.tokenBalance(d.flownet_contract_id)).toString()
  return {
    read_at_utc: new Date().toISOString(),
    note: 'Read by simulation at the time shown; a later read may differ.',
    invoices: inv,
    vaults,
    token_balances: balances,
    total_liability: (await fn.liability()).toString(),
    surplus: (await fn.surplus()).toString(),
  }
}

function linesFrom(invoices: InvoiceView[], out: SolverOutput): PlanLine[] {
  const lines = invoices.map((inv, i) => ({ invoiceId: inv.id, expectedVersion: inv.version, applied: BigInt(out.applied[i]) })).filter((l) => l.applied > 0n)
  return sortLines(lines)
}

async function proposePlan(proposer: Actor, created: Created[], budgets: Record<string, bigint>, expiresIn: bigint) {
  const views: InvoiceView[] = []
  for (const c of created) views.push((await fn.invoice(c.id))!)
  const solverInput: [string, string, bigint][] = views.map((v) => [alias.get(v.debtor)!, alias.get(v.creditor)!, v.remaining])
  const out = solve(solverInput, budgets)
  const lines = linesFrom(views, out)
  const problem = checkCanonicalLines(lines)
  if (problem) throw new Error(problem)
  if (BigInt(out.cleared) === 0n) throw new Error('G = 0: nothing to propose (spec §7.1)')
  const nonce = randomNonce()
  const expiresAt = nowSec() + expiresIn
  const local = planHash({
    networkId: d.network_id,
    contract: d.flownet_contract_id,
    token: d.expected_sac_id,
    proposer: proposer.address,
    nonce,
    expiresAt,
    lines,
  })
  const viewHash = await fn.onchainPlanHash(proposer.address, nonce, lines, expiresAt)
  if (viewHash !== local) throw new Error(`plan hash mismatch local ${local} chain ${viewHash}`)
  await fn.call(proposer, 'propose', [sc.address(proposer.address), sc.bytes32(nonce), sc.planLines(lines), sc.u64(expiresAt)], `propose (${proposer.name})`)
  const plan = (await fn.plan(local))!
  return {
    hash: local,
    nonce,
    expiresAt,
    lines,
    plan,
    solver: {
      input: {
        invoices: solverInput.map(([a, b, r]) => [a, b, r.toString()]),
        funds: Object.fromEntries(Object.entries(budgets).map(([k, v]) => [k, v.toString()])),
      },
      output: out,
    },
  }
}

async function approve(plan: string, who: Actor) {
  await fn.call(who, 'approve', [sc.bytes32(plan), sc.address(who.address)], `approve (${who.name})`)
  const tx = fn.txs[fn.txs.length - 1]
  const v = await fn.vault(who.address)
  return { wallet: who.name, address: who.address, tx_hash: tx.hash, ledger: tx.ledger, created_at: tx.created_at, vault_after: v }
}

function writeBundle(
  name: string,
  parts: Record<string, Record<string, unknown>>,
  extra: { plan_hash: string | null; solver_version: string | null; title: string; tcodes: string[] },
  events: unknown[],
  metrics: [string, string | number | bigint][],
) {
  const bundle = new Bundle(d.deployment_epoch, name)
  const ledgers = fn.txs.map((t) => t.ledger).filter((x): x is number => x !== null)
  bundle.json('manifest.json', {
    schema_version: 1,
    run_id: name,
    scenario: extra.title,
    acceptance_cases: extra.tcodes,
    epoch: d.deployment_epoch,
    utc: new Date().toISOString(),
    network_id: d.network_id,
    network_passphrase: d.network_passphrase,
    protocol: d.protocol_version,
    contract_id: d.flownet_contract_id,
    wasm_sha256: d.wasm_sha256,
    git_sha: gitSha(),
    token: d.expected_sac_id,
    asset: d.asset,
    decimals: 7,
    seed: null,
    seed_reason: 'No random dataset: fixed 10/8/7 fixture. Plan nonce and commitment salts are random per run.',
    solver_version: extra.solver_version,
    settings_digest: sha(JSON.stringify(d.limits)),
    limits: d.limits,
    toolchain: d.toolchain,
    plan_hash: extra.plan_hash,
    tx_hashes: fn.txs.map((t) => t.hash),
    ledger_range: ledgers.length ? [Math.min(...ledgers), Math.max(...ledgers)] : null,
    source: 'testnet',
  })
  for (const [file, body] of Object.entries(parts)) bundle.json(file, body)
  bundle.json('tx.json', { transactions: fn.txs, simulation_rejections: fn.rejections })
  bundle.jsonl('events.jsonl', events)
  bundle.csv('metrics.csv', ['metric', 'value'], metrics)
  bundle.seal()
  console.log(`\nEvidence: ${bundle.dir}`)
  return bundle.dir
}

async function main() {
  console.log(`FlowNet ${scenario}: ${S.title}`)
  const pf = await preflight(cfg, d.protocol_version)
  if (!pf.ok) throw new Error(`preflight failed: ${pf.problems.join('; ')}`)
  const assetProblems = await fn.checkAsset()
  if (assetProblems.length) throw new Error(`asset check failed: ${assetProblems.join('; ')}`)
  console.log(`  preflight ok · protocol ${pf.protocolVersion} · ledger ${pf.latestLedger} · SAC and decimals verified`)

  // Fixture reset (spec §12): return leftovers from earlier runs so each run starts clean.
  for (const w of [A, B, C]) {
    const v = await fn.vault(w.address)
    if (v.locked > 0n) throw new Error(`${w.name} has ${formatAmount(v.locked)} locked by an open plan: cancel or expire it first`)
    if (v.available > 0n)
      await fn.call(w, 'withdraw', [sc.address(w.address), sc.i128(v.available)], `reset: withdraw ${formatAmount(v.available)} (${w.name})`)
  }

  const created = await createInvoices([
    ['INV-001', B, A, 10n * UNIT], // A owes B 10
    ['INV-002', C, B, 8n * UNIT], // B owes C 8
    ['INV-003', A, C, 7n * UNIT], // C owes A 7
  ])

  if (scenario === 'canonical') {
    // T01 on-chain: same pair, same reference in lower case -> same ID -> refused.
    const first = created[0]
    await fn.expectRejected(
      B,
      'create_invoice',
      [
        sc.address(B.address),
        sc.address(A.address),
        sc.bytes32(refDigest(first.reference.toLowerCase())),
        sc.bytes32(first.commitment),
        sc.i128(first.face),
        sc.u64(nowSec()),
        sc.bool(true),
      ],
      'DuplicateInvoice',
      'duplicate reference, other case (T01)',
    )
  }

  if (S.deposit > 0n) await fn.call(A, 'deposit', [sc.address(A.address), sc.i128(S.deposit)], `deposit ${formatAmount(S.deposit)} (A)`)
  const before = await snapshot(created, [A, B, C])

  const expiresIn = scenario === 'expire' ? 330n : 1800n
  const p = await proposePlan(A, created, { [A.name]: S.budget, [B.name]: 0n, [C.name]: 0n }, expiresIn)
  console.log(`  plan ${p.hash.slice(0, 16)}… G=${formatAmount(BigInt(p.solver.output.cleared))} L=${formatAmount(BigInt(p.solver.output.net_funding))}`)

  const approvals: Record<string, unknown>[] = []
  let group2: { hash: string; created: Created[]; txHashes: string[] } | null = null

  if (scenario === 'cancel') {
    approvals.push(await approve(p.hash, A))
    await fn.expectRejected(A, 'withdraw', [sc.address(A.address), sc.i128(UNIT)], 'InsufficientAvailable', 'withdraw locked funds (T07)')
    await fn.call(B, 'cancel', [sc.bytes32(p.hash), sc.address(B.address)], 'cancel (B)')
    await fn.expectRejected(C, 'approve', [sc.bytes32(p.hash), sc.address(C.address)], 'Cancelled', 'approve after cancel (T28)')
    await fn.call(A, 'withdraw', [sc.address(A.address), sc.i128(UNIT)], 'withdraw 1 after cancel (A)')
  } else if (scenario === 'expire') {
    approvals.push(await approve(p.hash, A))
    await fn.expectRejected(D, 'expire', [sc.bytes32(p.hash)], 'NotExpired', 'expire before deadline (T16)')
    const waitMs = Number(p.expiresAt - nowSec() + 15n) * 1000
    console.log(`  waiting ${Math.round(waitMs / 1000)} s for the ledger to pass expiry…`)
    await sleep(waitMs)
    await fn.expectRejected(B, 'approve', [sc.bytes32(p.hash), sc.address(B.address)], 'Expired', 'approve after deadline (T16)')
    // D is not a member: anyone may expire. Uses no API or coordinator (T19).
    await fn.call(D, 'expire', [sc.bytes32(p.hash)], 'expire by non-member (D)')
    await fn.call(A, 'withdraw', [sc.address(A.address), sc.i128(UNIT)], 'withdraw 1 after expire (A)')
  } else {
    // Approvals at different times (F05), including B with net 0 (T08).
    approvals.push(await approve(p.hash, A))
    if (scenario === 'canonical') {
      await fn.expectRejected(A, 'approve', [sc.bytes32(p.hash), sc.address(A.address)], 'AlreadyApproved', 'approve twice (T15)')
      // Group 2 (D/E) is proposed now and never fully approved (T18).
      const g2Start = fn.txs.length
      const created2 = await createInvoices([
        ['G2-001', E, D, 5n * UNIT],
        ['G2-002', D, E, 4n * UNIT],
      ])
      const p2 = await proposePlan(D, created2, { D: 0n, E: 0n }, 1800n)
      await approve(p2.hash, D)
      group2 = { hash: p2.hash, created: created2, txHashes: fn.txs.slice(g2Start).map((t) => t.hash) }
    }
    await sleep(8000)
    approvals.push(await approve(p.hash, B))
    if (scenario === 'canonical') {
      await fn.expectRejected(D, 'settle', [sc.bytes32(p.hash)], 'NotReady', 'settle while C is missing (T09)')
    }
    await sleep(8000)
    approvals.push(await approve(p.hash, C))
    // Anyone may execute once all approvals are stored: D pays the fee here.
    await fn.call(D, 'settle', [sc.bytes32(p.hash)], 'settle by non-member (D)')
    if (scenario === 'canonical') {
      await fn.expectRejected(D, 'settle', [sc.bytes32(p.hash)], 'AlreadySettled', 'settle again (T15)')
    }
  }

  const after = await snapshot(created, [A, B, C])
  const plan = await fn.plan(p.hash)
  const receipt = await fn.receipt(p.hash)
  const startLedger = Math.min(...fn.txs.map((t) => t.ledger ?? Infinity))
  const endLedger = Math.max(...fn.txs.map((t) => t.ledger ?? 0))
  const events = (await fn.events(startLedger, endLedger)).filter((e) => fn.txs.some((t) => t.hash === e.tx_hash))

  let localDigest: string | null = null
  if (receipt) {
    const byId = new Map((after.invoices as unknown as InvoiceView[]).map((v) => [v.id, v]))
    localDigest = receiptDigest({
      plan: p.hash,
      settledAt: receipt.settledAt,
      totalApplied: receipt.totalApplied,
      totalPaid: receipt.totalPaid,
      outcome: p.lines.map((l) => ({
        invoiceId: l.invoiceId,
        applied: l.applied,
        remainingAfter: byId.get(l.invoiceId)!.remaining,
        versionAfter: byId.get(l.invoiceId)!.version,
      })),
    })
    if (localDigest !== receipt.digest) throw new Error(`receipt digest mismatch local ${localDigest} chain ${receipt.digest}`)
  }

  const fees = fn.txs.reduce((s, t) => s + BigInt(t.fee_charged ?? 0), 0n)
  const dir = writeBundle(
    runId,
    {
      'invoices.json': {
        wallets: Object.fromEntries([A, B, C].map((w) => [w.name, w.address])),
        invoices: created.map((c) => ({
          reference: c.reference,
          ref_digest: refDigest(c.reference),
          invoice_id: c.id,
          creditor: c.creditor.name,
          debtor: c.debtor.name,
          face: c.face,
          partial_ok: true,
          doc_commitment: c.commitment,
        })),
      },
      'plan.json': {
        plan_hash: p.hash,
        proposer: A.address,
        nonce: p.nonce,
        expires_at: p.expiresAt,
        lines: p.lines,
        members: plan?.members.map((m) => ({ wallet: alias.get(m), address: m })),
        nets: plan?.nets,
        status: plan?.status,
        solver: p.solver,
        hash_check: 'Plan hash computed locally (packages/schema) and by the contract view plan_hash: equal.',
      },
      'approvals.json': { approvals },
      'before.json': before,
      'after.json': { ...after, plan_status: plan?.status ?? 'Unknown', receipt: receipt ? { ...receipt, local_digest: localDigest } : null },
    },
    { plan_hash: p.hash, solver_version: p.solver.output.solver_version, title: S.title, tcodes: S.tcodes },
    events,
    [
      ['total_obligations_units', created.reduce((s, c) => s + c.face, 0n)],
      ['cleared_units_G', receipt?.totalApplied ?? 0n],
      ['net_funding_units_L', receipt?.totalPaid ?? 0n],
      ['transactions_submitted', fn.txs.length],
      ['transactions_success', fn.txs.filter((t) => t.status === 'SUCCESS').length],
      ['simulation_only_rejections', fn.rejections.length],
      ['fee_charged_stroops_total', fees],
    ],
  )

  if (group2) {
    // Separate bundle for the independent group: proposed, D approved, E never did.
    const g2 = new FlowNet(d, cfg, A.address)
    const plan2 = await g2.plan(group2.hash)
    const bundle = new Bundle(d.deployment_epoch, `${runId}-group2`)
    bundle.json('manifest.json', {
      schema_version: 1,
      run_id: `${runId}-group2`,
      scenario: 'Independent group D/E: proposed, D approved, E has not (T18)',
      epoch: d.deployment_epoch,
      utc: new Date().toISOString(),
      network_id: d.network_id,
      contract_id: d.flownet_contract_id,
      token: d.expected_sac_id,
      plan_hash: group2.hash,
      source: 'testnet',
      tx_hashes: group2.txHashes,
    })
    bundle.json('plan.json', {
      plan_hash: group2.hash,
      status: plan2?.status,
      approvals_bitmap: plan2?.approvals,
      members: plan2?.members.map((m) => ({ wallet: alias.get(m), address: m })),
      lines: plan2?.lines,
    })
    bundle.json('invoices.json', {
      invoices: group2.created.map((c) => ({ reference: c.reference, invoice_id: c.id, creditor: c.creditor.name, debtor: c.debtor.name, face: c.face })),
    })
    bundle.seal()
    console.log(`Evidence (group 2): ${bundle.dir}`)
  }

  console.log(`\n${fn.txs.length} transactions, ${fn.rejections.length} simulation-only rejections, fees ${fees} stroops`)
  if (receipt)
    console.log(`receipt G=${formatAmount(receipt.totalApplied)} L=${formatAmount(receipt.totalPaid)} digest ${receipt.digest.slice(0, 16)}… (matches local)`)
  return dir
}

main().catch((e) => {
  console.error(`\nFAILED: ${e instanceof Error ? e.message : String(e)}`)
  if (fn.txs.length) console.error(`Transactions already on chain: ${fn.txs.map((t) => t.hash).join(', ')}`)
  process.exit(1)
})
