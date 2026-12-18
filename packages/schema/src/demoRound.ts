/**
 * The one-wallet demo round with the demo counterparties B and C.
 *
 * Round n for user U is a three-invoice cycle:
 *   UB: U owes B 10   (created by B, accepted by U in their wallet)
 *   BC: B owes C 8    (created by C, accepted by B)
 *   CU: C owes U 7    (created by U in their wallet, accepted by C)
 *
 * References are deterministic, so the browser, the server and a verifier can
 * all find the invoices of a round from the user's address alone, without a
 * scan of contract events. The amounts are those of the canonical example.
 */
import { UNIT } from './amount.ts'
import { checkCanonicalLines, invoiceId, normalizeReference, planHash, refDigest, type Hex, type PlanLine } from './hashing.ts'
import { participants, type InvoiceView, type PlanStatusName } from './model.ts'
import { solve } from './solver.ts'

export type Leg = 'UB' | 'BC' | 'CU'
export const LEGS: readonly Leg[] = ['UB', 'BC', 'CU']

export const DEMO_FACE: Readonly<Record<Leg, bigint>> = { UB: 10n * UNIT, BC: 8n * UNIT, CU: 7n * UNIT }
/** The counterparties accept invoices, and approve net payments, up to this amount. */
export const COUNTERPARTY_LIMIT = 20n * UNIT
export const DEMO_MAX_ROUNDS = 25

export interface DemoParties {
  user: string
  B: string
  C: string
}

export interface DemoDeployment {
  networkId: Hex
  contract: string
}

export function demoReference(user: string, round: number, leg: Leg): string {
  if (!Number.isInteger(round) || round < 1 || round > DEMO_MAX_ROUNDS) throw new Error(`round must be 1–${DEMO_MAX_ROUNDS}`)
  return normalizeReference(`FNDEMO-${user.slice(1, 17)}-R${round}-${leg}`)
}

export function demoLeg(p: DemoParties, leg: Leg): { creditor: string; debtor: string; face: bigint } {
  if (leg === 'UB') return { creditor: p.B, debtor: p.user, face: DEMO_FACE.UB }
  if (leg === 'BC') return { creditor: p.C, debtor: p.B, face: DEMO_FACE.BC }
  return { creditor: p.user, debtor: p.C, face: DEMO_FACE.CU }
}

export function demoInvoiceId(d: DemoDeployment, p: DemoParties, round: number, leg: Leg): Hex {
  const { creditor, debtor } = demoLeg(p, leg)
  return invoiceId({ networkId: d.networkId, contract: d.contract, creditor, debtor, refDigest: refDigest(demoReference(p.user, round, leg)) })
}

/** The plain record both parties hold; its salted hash is the on-chain commitment. Synthetic demo data. */
export function demoRecord(p: DemoParties, round: number, leg: Leg, dueAt: bigint, assetCode: string): string {
  const { creditor, debtor, face } = demoLeg(p, leg)
  const units = face / UNIT
  return `${demoReference(p.user, round, leg)},${debtor},${creditor},${units}.0000000,${assetCode},${dueAt},true`
}

const CLOSED: ReadonlySet<string> = new Set(['Paid', 'Rejected', 'Voided'])

/**
 * The round in progress: the first n whose UB invoice is missing or not yet
 * closed. A closed UB (paid, rejected or voided) moves to the next round.
 */
export async function currentRound(
  getInvoice: (round: number, leg: Leg) => Promise<InvoiceView | null>,
): Promise<{ round: number; invoices: Partial<Record<Leg, InvoiceView>> }> {
  for (let n = 1; n <= DEMO_MAX_ROUNDS; n++) {
    const ub = await getInvoice(n, 'UB')
    if (ub && CLOSED.has(ub.status)) continue
    const [bc, cu] = ub ? await Promise.all([getInvoice(n, 'BC'), getInvoice(n, 'CU')]) : [null, null]
    const invoices: Partial<Record<Leg, InvoiceView>> = {}
    if (ub) invoices.UB = ub
    if (bc) invoices.BC = bc
    if (cu) invoices.CU = cu
    return { round: n, invoices }
  }
  throw new Error(`this address has used all ${DEMO_MAX_ROUNDS} demo rounds`)
}

// ------------------------------------------------------------ plan review

export interface PlanForReview {
  hash: Hex
  proposer: string
  nonce: Hex
  expiresAt: bigint
  lines: PlanLine[]
  members: string[]
  nets: bigint[]
  approvals: number
  status: PlanStatusName
}

export interface PlanReview {
  ok: boolean
  /** exact: the solver returns the same lines. equivalent: same total cleared and the same net for this wallet. */
  match: 'exact' | 'equivalent' | 'none'
  problems: string[]
  /** This wallet's net in the plan: positive = it pays into the plan, negative = it receives. */
  net: bigint | null
  alreadyApproved: boolean
}

/**
 * Everything a counterparty checks before it signs approve(plan). Pure, so the
 * server, its tests and the browser can run the same review.
 *
 * 1. The hash recomputed from the plan's own fields equals the plan hash.
 * 2. Lines are canonical, every invoice is current (version, status, due,
 *    not locked by another plan, applied ≤ remaining, partial allowed).
 * 3. Members and nets recomputed from the lines equal those stored.
 * 4. The same solver, run on the line invoices with funds equal to each
 *    payer's net, clears the same total and gives this wallet the same net.
 * 5. This wallet is a member, has not approved, and pays at most the limit.
 */
export function reviewPlan(input: {
  plan: PlanForReview
  invoices: ReadonlyMap<Hex, InvoiceView>
  wallet: string
  deployment: DemoDeployment & { token: string }
  now: bigint
  limit?: bigint
}): PlanReview {
  const { plan, invoices, wallet, deployment, now } = input
  const limit = input.limit ?? COUNTERPARTY_LIMIT
  const problems: string[] = []
  const fail = (match: PlanReview['match'] = 'none', net: bigint | null = null, alreadyApproved = false): PlanReview => ({
    ok: false,
    match,
    problems,
    net,
    alreadyApproved,
  })

  if (plan.status !== 'Proposed' && plan.status !== 'Approving') problems.push(`plan is ${plan.status}, not open for approval`)
  if (plan.expiresAt <= now) problems.push('plan has expired')
  const recomputed = planHash({
    networkId: deployment.networkId,
    contract: deployment.contract,
    token: deployment.token,
    proposer: plan.proposer,
    nonce: plan.nonce,
    expiresAt: plan.expiresAt,
    lines: plan.lines,
  })
  if (recomputed !== plan.hash.toLowerCase()) problems.push(`plan hash does not match its contents (recomputed ${recomputed})`)
  const canon = checkCanonicalLines(plan.lines)
  if (canon) problems.push(canon)

  const idx = plan.members.indexOf(wallet)
  if (idx < 0) problems.push('this wallet is not a member of the plan')
  if (problems.length) return fail()
  const alreadyApproved = (plan.approvals & (1 << idx)) !== 0

  for (const l of plan.lines) {
    const inv = invoices.get(l.invoiceId)
    if (!inv) {
      problems.push(`invoice ${l.invoiceId} could not be read`)
      continue
    }
    if (inv.version !== l.expectedVersion) problems.push(`invoice ${l.invoiceId} changed (version ${inv.version}, plan expects ${l.expectedVersion})`)
    if (inv.status !== 'Open' && inv.status !== 'Partial') problems.push(`invoice ${l.invoiceId} is ${inv.status}`)
    if (inv.lockPlan && inv.lockPlan !== plan.hash.toLowerCase()) problems.push(`invoice ${l.invoiceId} is locked by another plan`)
    if (inv.dueAt > now) problems.push(`invoice ${l.invoiceId} is not due yet`)
    if (l.applied > inv.remaining) problems.push(`invoice ${l.invoiceId}: applied ${l.applied} exceeds remaining ${inv.remaining}`)
    if (!inv.partialOk && l.applied !== inv.remaining) problems.push(`invoice ${l.invoiceId} does not allow partial settlement`)
  }
  if (problems.length) return fail('none', null, alreadyApproved)

  const p = participants(plan.lines, invoices as Map<string, InvoiceView>)
  const stored = new Map(plan.members.map((m, i) => [m, plan.nets[i]]))
  const computed = new Map(p.members.map((m, i) => [m, p.nets[i]]))
  if (stored.size !== computed.size || [...computed].some(([m, n]) => stored.get(m) !== n)) {
    problems.push('members or nets stored in the plan differ from the ones recomputed from its lines')
    return fail('none', null, alreadyApproved)
  }
  const net = computed.get(wallet)!

  // Same solver, same invoices, each payer's own net as its budget.
  const ordered = plan.lines.map((l) => invoices.get(l.invoiceId)!)
  const funds = Object.fromEntries(p.members.map((m, i) => [m, p.nets[i] > 0n ? p.nets[i] : 0n]))
  let match: PlanReview['match'] = 'none'
  try {
    const s = solve(
      ordered.map((i) => [i.debtor, i.creditor, i.remaining] as const),
      funds,
    )
    const cleared = plan.lines.reduce((t, l) => t + l.applied, 0n)
    if (s.applied.every((a, k) => a === plan.lines[k].applied)) match = 'exact'
    else if (s.cleared === cleared) {
      const solvedLines = plan.lines.map((l, k) => ({ invoiceId: l.invoiceId, applied: s.applied[k] })).filter((l) => l.applied > 0n)
      const sp = participants(solvedLines, invoices as Map<string, InvoiceView>)
      const solvedNet = sp.nets[sp.members.indexOf(wallet)] ?? 0n
      if (solvedNet === net) match = 'equivalent'
      else problems.push(`the solver gives this wallet a net of ${solvedNet}, the plan ${net}`)
    } else problems.push(`the solver clears ${s.cleared} on these invoices, the plan ${cleared}`)
  } catch (e) {
    problems.push(`solver: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (net > limit) problems.push(`this wallet would pay ${net}, over the limit of ${limit}`)
  if (alreadyApproved) problems.push('this wallet has already approved')
  return { ok: problems.length === 0, match, problems, net, alreadyApproved }
}
