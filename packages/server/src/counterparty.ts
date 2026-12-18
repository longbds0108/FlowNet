/**
 * POST /api/counterparty — demo wallets B and C act as the other companies, so
 * one person with one wallet can run a full FlowNet round on Testnet.
 *
 *   { action: "seed",    address }  B bills the user 10; C bills B 8 and B accepts.
 *                                   The user then accepts, and bills C 7 from their wallet.
 *   { action: "respond", invoice }  B or C accepts an invoice it owes, up to 20 FUSD.
 *   { action: "approve", plan }     B and C approve a plan only after reviewPlan passes:
 *                                   hash recomputed, invoices current, nets recomputed,
 *                                   same solver result, net payment at most 20 FUSD.
 *                                   Deposits first when its net payment needs it.
 *
 * The counterparties never settle, cancel, withdraw or sign anything else: every
 * send goes through `send`, which allows only the four methods in ALLOWED.
 */
import { randomBytes } from 'node:crypto'

import type { xdr } from '@stellar/stellar-sdk'
import {
  COUNTERPARTY_LIMIT,
  currentRound,
  decode,
  demoInvoiceId,
  demoLeg,
  demoRecord,
  demoReference,
  docCommitment,
  formatAmount,
  invoiceFromNative,
  planFromNative,
  prepare,
  read,
  refDigest,
  reviewPlan,
  sc,
  submit,
  vaultFromNative,
  type InvoiceView,
  type Leg,
  type PlanView,
  type VaultView,
} from '@flownet/schema'

import {
  assertTestnet,
  audit,
  CHAIN,
  clientIp,
  DEPLOYMENT,
  flag,
  guarded,
  HttpProblem,
  isAccount,
  json,
  readJson,
  SAC_CHAIN,
  type Env,
  type Handler,
  type RateStore,
  type ServerActor,
} from './core.ts'
import { horizonAccount, payFusd, serial } from './faucet.ts'

export const ALLOWED = ['create_invoice', 'respond_invoice', 'deposit', 'approve'] as const
export type AllowedMethod = (typeof ALLOWED)[number]

export interface CounterpartyDeps {
  env: Env
  store: RateStore
  bots: { B: ServerActor | null; C: ServerActor | null }
  /** Optional: tops a counterparty up with FUSD when it must deposit and is short. */
  issuer: ServerActor | null
  guard: () => Promise<void>
  now: () => bigint
  accountExists: (address: string) => Promise<boolean>
  getInvoice: (id: string) => Promise<InvoiceView | null>
  getPlan: (hash: string) => Promise<PlanView | null>
  getVault: (address: string) => Promise<VaultView>
  tokenBalance: (address: string) => Promise<bigint>
  call: (actor: ServerActor, method: AllowedMethod, args: xdr.ScVal[]) => Promise<{ hash: string; returnValue?: xdr.ScVal }>
  pay: (issuer: ServerActor, to: string, amount: bigint) => Promise<string>
}

const HEX32 = /^[0-9a-f]{64}$/

/** The only path to a signature. Anything outside ALLOWED (settle, cancel, withdraw…) is refused here. */
export async function send(deps: CounterpartyDeps, actor: ServerActor, method: string, args: xdr.ScVal[]) {
  if (!(ALLOWED as readonly string[]).includes(method)) throw new Error(`the demo counterparty never calls ${method}`)
  await deps.guard()
  return deps.call(actor, method as AllowedMethod, args)
}

function botsOrFail(deps: CounterpartyDeps): { B: ServerActor; C: ServerActor } {
  if (!flag(deps.env, 'COUNTERPARTY_ENABLED', true)) throw new HttpProblem(503, 'The demo counterparty is switched off (COUNTERPARTY_ENABLED=false).')
  const { B, C } = deps.bots
  if (!B || !C) throw new HttpProblem(503, 'The demo counterparty is not configured on this deployment (keys for B and C are not set).')
  return { B, C }
}

async function limit(store: RateStore, key: string, seconds: number, what: string) {
  const slot = await store.take(key, seconds)
  if (!slot.ok) throw new HttpProblem(429, `${what} Try again in ${slot.retryAfter} s.`)
}

const D = { networkId: DEPLOYMENT.network_id, contract: DEPLOYMENT.flownet_contract_id }

// ---------------------------------------------------------------- seed

export interface SeedAnswer {
  status: 'seeded'
  round: number
  invoices: Record<Leg, { id: string; reference: string; creditor: string; debtor: string; face: string; status: string }>
  transactions: { action: string; tx_hash: string }[]
  next: string
}

export async function seed(deps: CounterpartyDeps, address: string, ip: string): Promise<SeedAnswer> {
  const { B, C } = botsOrFail(deps)
  if (!isAccount(address)) throw new HttpProblem(400, 'address must be a Stellar account (G…).')
  if ([B.address, C.address, DEPLOYMENT.asset.issuer].includes(address)) throw new HttpProblem(400, 'Use your own wallet, not a demo counterparty.')
  await deps.guard()
  if (!(await deps.accountExists(address))) throw new HttpProblem(400, 'This account does not exist on Testnet yet. Use "Get test FUSD" first.')
  await limit(deps.store, `cp:seed:addr:${address}`, 120, 'A sample cycle was requested for this address moments ago.')
  await limit(deps.store, `cp:seed:ip:${ip}`, 60, 'A sample cycle was requested from this network moments ago.')

  const parties = { user: address, B: B.address, C: C.address }
  const idOf = (round: number, leg: Leg) => demoInvoiceId(D, parties, round, leg)
  const { round, invoices } = await currentRound((n, leg) => deps.getInvoice(idOf(n, leg)))
  const transactions: SeedAnswer['transactions'] = []
  const dueAt = deps.now() - 120n

  const create = async (leg: Leg, creditor: ServerActor) => {
    const l = demoLeg(parties, leg)
    const reference = demoReference(address, round, leg)
    const commitment = docCommitment(new Uint8Array(randomBytes(32)), new TextEncoder().encode(demoRecord(parties, round, leg, dueAt, DEPLOYMENT.asset.code)))
    const r = await send(deps, creditor, 'create_invoice', [
      sc.address(l.creditor),
      sc.address(l.debtor),
      sc.bytes32(refDigest(reference)),
      sc.bytes32(commitment),
      sc.i128(l.face),
      sc.u64(dueAt),
      sc.bool(true),
    ])
    transactions.push({ action: `create ${leg}`, tx_hash: r.hash })
    await audit(deps.env, deps.store, {
      service: 'counterparty',
      action: `create_invoice ${leg}`,
      actor: creditor.address,
      subject: address,
      invoice: idOf(round, leg),
      tx_hash: r.hash,
      result: 'ok',
    })
  }

  // B's leg and C's leg run side by side: different accounts, different sequence numbers.
  await Promise.all([
    invoices.UB ? null : create('UB', B),
    (async () => {
      let bc = invoices.BC ?? null
      if (!bc) {
        await create('BC', C)
        bc = await deps.getInvoice(idOf(round, 'BC'))
      }
      if (bc?.status === 'Pending') {
        const r = await send(deps, B, 'respond_invoice', [sc.bytes32(idOf(round, 'BC')), sc.bool(true)])
        transactions.push({ action: 'accept BC', tx_hash: r.hash })
        await audit(deps.env, deps.store, {
          service: 'counterparty',
          action: 'respond_invoice accept BC',
          actor: B.address,
          invoice: idOf(round, 'BC'),
          tx_hash: r.hash,
          result: 'ok',
        })
      }
    })(),
  ])

  const after = await Promise.all((['UB', 'BC', 'CU'] as Leg[]).map((leg) => deps.getInvoice(idOf(round, leg))))
  const out = {} as SeedAnswer['invoices']
  ;(['UB', 'BC', 'CU'] as Leg[]).forEach((leg, k) => {
    const l = demoLeg(parties, leg)
    out[leg] = {
      id: idOf(round, leg),
      reference: demoReference(address, round, leg),
      creditor: l.creditor,
      debtor: l.debtor,
      face: formatAmount(l.face),
      status: after[k]?.status ?? 'NotCreated',
    }
  })
  return {
    status: 'seeded',
    round,
    invoices: out,
    transactions,
    next: 'Accept the invoice from B in your wallet, then bill C 7 FUSD with the reference shown; C accepts it on request.',
  }
}

// ---------------------------------------------------------------- respond

export async function respond(deps: CounterpartyDeps, invoice: string, ip: string) {
  const bots = botsOrFail(deps)
  const id = invoice.toLowerCase()
  if (!HEX32.test(id)) throw new HttpProblem(400, 'invoice must be a 32-byte hex id.')
  await deps.guard()
  await limit(deps.store, `cp:respond:ip:${ip}`, 5, 'Too many requests from this network.')
  const inv = await deps.getInvoice(id)
  if (!inv) throw new HttpProblem(404, 'No such invoice on the FlowNet contract.')
  const bot = [bots.B, bots.C].find((b) => b.address === inv.debtor)
  const refuse = async (status: number, reason: string) => {
    await audit(deps.env, deps.store, { service: 'counterparty', action: 'respond_invoice', actor: bot?.address, invoice: id, result: 'refused', reason })
    throw new HttpProblem(status, reason)
  }
  if (!bot) return refuse(403, 'The debtor of this invoice is not a demo counterparty (B or C).')
  if (inv.status !== 'Pending') return { status: 'unchanged', invoice: id, invoice_status: inv.status, message: `The invoice is already ${inv.status}.` }
  if (inv.face > COUNTERPARTY_LIMIT) return refuse(403, `The demo counterparty accepts invoices up to ${formatAmount(COUNTERPARTY_LIMIT)} FUSD.`)
  await limit(deps.store, `cp:respond:inv:${id}`, 30, 'This invoice is being answered already.')
  const r = await send(deps, bot, 'respond_invoice', [sc.bytes32(id), sc.bool(true)])
  await audit(deps.env, deps.store, {
    service: 'counterparty',
    action: 'respond_invoice accept',
    actor: bot.address,
    invoice: id,
    tx_hash: r.hash,
    result: 'ok',
  })
  return { status: 'accepted', invoice: id, by: bot.name, tx_hash: r.hash, explorer: `${DEPLOYMENT.explorer_url}/tx/${r.hash}` }
}

// ---------------------------------------------------------------- approve

/** Deposit if this wallet's net payment needs it, then approve. Never anything else. */
async function approveOne(deps: CounterpartyDeps, hash: string, bot: ServerActor, review: ReturnType<typeof reviewPlan>) {
  if (review.alreadyApproved) return { wallet: bot.name, address: bot.address, status: 'already_approved' as const }
  const steps: { action: string; tx_hash: string }[] = []
  const net = review.net ?? 0n
  if (net > 0n) {
    const v = await deps.getVault(bot.address)
    const short = net - v.available
    if (short > 0n) {
      const bal = await deps.tokenBalance(bot.address)
      if (bal < short) {
        if (!deps.issuer) throw new HttpProblem(503, `${bot.name} holds too little FUSD to deposit ${formatAmount(short)}.`)
        const h = await deps.pay(deps.issuer, bot.address, short - bal)
        steps.push({ action: `issuer tops ${bot.name} up`, tx_hash: h })
        await audit(deps.env, deps.store, {
          service: 'counterparty',
          action: 'top_up',
          actor: deps.issuer.address,
          subject: bot.address,
          plan: hash,
          tx_hash: h,
          result: 'ok',
        })
      }
      const d = await send(deps, bot, 'deposit', [sc.address(bot.address), sc.i128(short)])
      steps.push({ action: `${bot.name} deposits ${formatAmount(short)}`, tx_hash: d.hash })
      await audit(deps.env, deps.store, { service: 'counterparty', action: 'deposit', actor: bot.address, plan: hash, tx_hash: d.hash, result: 'ok' })
    }
  }
  const a = await send(deps, bot, 'approve', [sc.bytes32(hash), sc.address(bot.address)])
  steps.push({ action: `${bot.name} approves`, tx_hash: a.hash })
  await audit(deps.env, deps.store, {
    service: 'counterparty',
    action: `approve (${review.match})`,
    actor: bot.address,
    plan: hash,
    tx_hash: a.hash,
    result: 'ok',
  })
  return { wallet: bot.name, address: bot.address, status: 'approved' as const, match: review.match, net: formatAmount(net), steps }
}

export async function approve(deps: CounterpartyDeps, plan: string, ip: string) {
  const bots = botsOrFail(deps)
  const hash = plan.toLowerCase()
  if (!HEX32.test(hash)) throw new HttpProblem(400, 'plan must be a 32-byte hex hash.')
  await deps.guard()
  await limit(deps.store, `cp:approve:ip:${ip}`, 5, 'Too many requests from this network.')
  const p = await deps.getPlan(hash)
  if (!p) throw new HttpProblem(404, 'No such plan on the FlowNet contract.')
  const invoices = new Map<string, InvoiceView>()
  for (const l of p.lines) {
    const inv = await deps.getInvoice(l.invoiceId)
    if (inv) invoices.set(l.invoiceId, inv)
  }
  const mine = [bots.B, bots.C].filter((b) => p.members.includes(b.address))
  if (mine.length === 0) {
    await audit(deps.env, deps.store, { service: 'counterparty', action: 'approve', plan: hash, result: 'refused', reason: 'no demo counterparty in plan' })
    throw new HttpProblem(403, 'Neither B nor C is a member of this plan.')
  }

  const reviews = mine.map((bot) => ({
    bot,
    review: reviewPlan({
      plan: p,
      invoices,
      wallet: bot.address,
      deployment: { ...D, token: DEPLOYMENT.expected_sac_id },
      now: deps.now(),
    }),
  }))
  const blocking = reviews.filter((r) => !r.review.ok && !(r.review.alreadyApproved && r.review.problems.length === 1))
  if (blocking.length) {
    const reason = blocking.flatMap((r) => r.review.problems.map((x) => `${r.bot.name}: ${x}`)).join('; ')
    for (const r of blocking) {
      await audit(deps.env, deps.store, { service: 'counterparty', action: 'approve', actor: r.bot.address, plan: hash, result: 'refused', reason })
    }
    throw new HttpProblem(409, `Not approved. ${reason}`)
  }
  if (await deps.store.take(`cp:approve:plan:${hash}`, 30).then((s) => !s.ok)) throw new HttpProblem(429, 'This plan is being approved already.')

  // One after the other: the last approval makes the plan Ready and writes the
  // invoice locks, so it must be simulated after the earlier approvals landed.
  const results = []
  for (const { bot, review } of reviews) results.push(await approveOne(deps, hash, bot, review))
  return { status: 'reviewed', plan: hash, results, message: 'The demo counterparties never settle. Settle from your wallet once the plan is Ready.' }
}

// ---------------------------------------------------------------- HTTP

export function counterpartyHandler(deps: CounterpartyDeps): Handler {
  return guarded(async (req) => {
    if (req.method !== 'POST') return json({ error: 'Use POST with {"action":"seed"|"respond"|"approve", …}.' }, 405, { allow: 'POST' })
    const body = await readJson<{ action?: string; address?: string; invoice?: string; plan?: string }>(req)
    const ip = clientIp(req)
    if (body.action === 'seed') return json(await seed(deps, String(body.address ?? ''), ip))
    if (body.action === 'respond') return json(await respond(deps, String(body.invoice ?? ''), ip))
    if (body.action === 'approve') return json(await approve(deps, String(body.plan ?? ''), ip))
    throw new HttpProblem(400, 'action must be seed, respond or approve.')
  })
}

// ---------------------------------------------------------------- real dependencies

export function liveCounterpartyDeps(env: Env, store: RateStore, bots: CounterpartyDeps['bots'], issuer: ServerActor | null): CounterpartyDeps {
  const reader = DEPLOYMENT.reader_account
  return {
    env,
    store,
    bots,
    issuer,
    guard: () => assertTestnet(),
    now: () => BigInt(Math.floor(Date.now() / 1000)),
    accountExists: async (a) => (await horizonAccount(a)).exists,
    // get_invoice and get_plan return Option: None decodes to null.
    getInvoice: async (id) => {
      const n = decode(await read(CHAIN, reader, 'get_invoice', [sc.bytes32(id)])) as Record<string, unknown> | null
      return n ? invoiceFromNative(id, n) : null
    },
    getPlan: async (hash) => {
      const n = decode(await read(CHAIN, reader, 'get_plan', [sc.bytes32(hash)])) as Record<string, unknown> | null
      return n ? planFromNative(hash, n) : null
    },
    getVault: async (a) => vaultFromNative(decode(await read(CHAIN, reader, 'get_vault', [sc.address(a)])) as Record<string, unknown>),
    tokenBalance: async (a) => BigInt(decode(await read(SAC_CHAIN, reader, 'balance', [sc.address(a)])) as bigint),
    call: (actor, method, args) =>
      serial(actor.address, async () => {
        const p = await prepare(CHAIN, actor.address, method, args, 60)
        const r = await submit(CHAIN, p, actor.sign, undefined, { budgetMs: 25_000 })
        if (r.status !== 'SUCCESS') throw new Error(`${method} by ${actor.name} did not succeed (${r.status}): ${r.hash}`)
        return { hash: r.hash, returnValue: r.returnValue }
      }),
    pay: (i, to, amt) => payFusd(i, to, amt),
  }
}
