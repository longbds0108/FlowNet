/**
 * Independent checks over an evidence bundle (spec §13). Recomputes hashes and
 * arithmetic from the raw files; never calls the solver.
 */
import { invoiceId, networkId, planHash, receiptDigest, refDigest, sha256, toHex } from '@flownet/schema'

export type Status = 'PASS' | 'FAIL' | 'MISSING' | 'UNCHECKED' | 'SKIP'

export interface Check {
  id: string
  status: Status
  detail: string
  source: 'bundle' | 'rpc'
}

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** Environment-neutral bundle: works in Node (cli.ts) and in the browser (/verify). */
export interface Bundle {
  name: string
  files: Map<string, Json>
  raw: Map<string, Uint8Array>
}

export function bundleFrom(name: string, entries: [string, Uint8Array][]): Bundle {
  const files = new Map<string, Json>()
  const raw = new Map<string, Uint8Array>()
  const dec = new TextDecoder()
  for (const [f, data] of entries) {
    raw.set(f, data)
    if (f.endsWith('.json')) {
      try {
        files.set(f, JSON.parse(dec.decode(data)))
      } catch {
        /* reported by the checksum / presence checks */
      }
    }
  }
  return { name, files, raw }
}

const big = (v: unknown) => BigInt(v as string)

export function checkBundle(b: Bundle): { checks: Check[]; facts: Json } {
  const checks: Check[] = []
  const add = (id: string, status: Status, detail: string) => checks.push({ id, status, detail, source: 'bundle' })
  const facts: Json = {}

  // 1. checksums
  const sums = b.raw.get('SHA256SUMS')
  if (!sums) {
    add('checksums', 'MISSING', 'SHA256SUMS not found')
  } else {
    const listed = new Set<string>()
    const bad: string[] = []
    for (const line of new TextDecoder().decode(sums).trim().split('\n')) {
      const [hash, name] = line.split(/\s+/)
      listed.add(name)
      const data = b.raw.get(name)
      if (!data) bad.push(`${name} missing`)
      else if (toHex(sha256(data)) !== hash) bad.push(`${name} changed`)
    }
    const extra = [...b.raw.keys()].filter((f) => f !== 'SHA256SUMS' && f !== 'verification.json' && !listed.has(f))
    if (extra.length) bad.push(`unlisted: ${extra.join(', ')}`)
    add('checksums', bad.length ? 'FAIL' : 'PASS', bad.length ? bad.join('; ') : `${listed.size} files match SHA256SUMS`)
  }

  const m = b.files.get('manifest.json')
  if (!m) {
    add('manifest', 'MISSING', 'manifest.json not found')
    return { checks, facts }
  }
  facts.manifest = m
  const required = ['schema_version', 'run_id', 'epoch', 'utc', 'network_id', 'contract_id', 'token', 'plan_hash', 'source']
  const absent = required.filter((k) => !(k in m))
  add('manifest.fields', absent.length ? 'FAIL' : 'PASS', absent.length ? `missing: ${absent.join(', ')}` : 'required fields present')
  if (m.network_passphrase) {
    const nid = networkId(m.network_passphrase)
    add(
      'manifest.network_id',
      nid === m.network_id ? 'PASS' : 'FAIL',
      nid === m.network_id ? `network_id = SHA-256("${m.network_passphrase}")` : `network_id ${m.network_id} != SHA-256(passphrase) ${nid}`,
    )
  }
  add('data_class', m.data_class === 'synthetic' ? 'PASS' : 'FAIL', `data_class=${m.data_class}, share=${m.share}`)

  // 2. invoices: reference -> ref digest -> invoice ID
  const invFile = b.files.get('invoices.json')
  const wallets: Record<string, string> = invFile?.wallets ?? {}
  if (!invFile) add('invoices.ids', 'MISSING', 'invoices.json not found')
  else if (!invFile.wallets) add('invoices.ids', 'UNCHECKED', 'wallet addresses not in bundle')
  else {
    const bad: string[] = []
    for (const inv of invFile.invoices) {
      const rd = refDigest(inv.reference)
      if (inv.ref_digest && rd !== inv.ref_digest) bad.push(`${inv.reference}: ref_digest`)
      const id = invoiceId({ networkId: m.network_id, contract: m.contract_id, creditor: wallets[inv.creditor], debtor: wallets[inv.debtor], refDigest: rd })
      if (id !== inv.invoice_id) bad.push(`${inv.reference}: invoice_id`)
    }
    add(
      'invoices.ids',
      bad.length ? 'FAIL' : 'PASS',
      bad.length ? `recomputed differs: ${bad.join('; ')}` : `${invFile.invoices.length} invoice IDs recomputed from reference, wallets, network and contract`,
    )
  }

  // 3. plan hash
  const plan = b.files.get('plan.json')
  if (!plan) {
    add('plan.hash', 'MISSING', 'plan.json not found')
    return { checks, facts }
  }
  const lines = (plan.lines ?? []).map((l: Json) => ({ invoiceId: l.invoiceId, expectedVersion: big(l.expectedVersion), applied: big(l.applied) }))
  if (plan.proposer && plan.nonce && plan.expires_at) {
    const h = planHash({
      networkId: m.network_id,
      contract: m.contract_id,
      token: m.token,
      proposer: plan.proposer,
      nonce: plan.nonce,
      expiresAt: big(plan.expires_at),
      lines,
    })
    const ok = h === plan.plan_hash && h === m.plan_hash
    add(
      'plan.hash',
      ok ? 'PASS' : 'FAIL',
      ok
        ? `plan hash ${h.slice(0, 16)}… recomputed from XDR of lines, expiry, nonce, proposer, token, contract, network`
        : `recomputed ${h} != plan.json ${plan.plan_hash} / manifest ${m.plan_hash}`,
    )
  } else add('plan.hash', 'UNCHECKED', 'plan content incomplete in bundle')

  const before = b.files.get('before.json')
  const after = b.files.get('after.json')
  if (!before || !after) {
    add('arithmetic', 'MISSING', 'before.json / after.json not in bundle: cannot check balances')
    facts.status = plan.status
    return { checks, facts }
  }

  // 4. arithmetic from raw state
  const byIdBefore = new Map<string, Json>(before.invoices.map((i: Json) => [i.id, i]))
  const byIdAfter = new Map<string, Json>(after.invoices.map((i: Json) => [i.id, i]))
  const net = new Map<string, bigint>()
  let G = 0n
  const lineProblems: string[] = []
  for (const l of lines) {
    const inv = byIdBefore.get(l.invoiceId)
    if (!inv) {
      lineProblems.push(`${l.invoiceId.slice(0, 8)} not in before.json`)
      continue
    }
    if (l.applied <= 0n || l.applied > big(inv.remaining)) lineProblems.push(`${inv.reference}: applied ${l.applied} outside 0..${inv.remaining}`)
    if (big(inv.version) !== l.expectedVersion) lineProblems.push(`${inv.reference}: version ${inv.version} != expected ${l.expectedVersion}`)
    G += l.applied
    net.set(inv.debtor, (net.get(inv.debtor) ?? 0n) + l.applied)
    net.set(inv.creditor, (net.get(inv.creditor) ?? 0n) - l.applied)
  }
  const nets = [...net.values()]
  const L = nets.reduce((s, n) => s + (n > 0n ? n : 0n), 0n)
  const sum = nets.reduce((s, n) => s + n, 0n)
  facts.G = G
  facts.L = L
  facts.nets = Object.fromEntries(net)
  add(
    'plan.lines',
    lineProblems.length ? 'FAIL' : 'PASS',
    lineProblems.length ? lineProblems.join('; ') : `${lines.length} lines within remaining and at the expected version`,
  )
  add('plan.balance', sum === 0n ? 'PASS' : 'FAIL', `Σnet = ${sum}; G = ${G}, L = ${L}`)

  const settled = after.plan_status === 'Settled'
  facts.status = after.plan_status
  const receipt = after.receipt
  if (settled) {
    // residuals and statuses
    const resid: string[] = []
    for (const l of lines) {
      const b0 = byIdBefore.get(l.invoiceId)
      const a1 = byIdAfter.get(l.invoiceId)
      if (!b0 || !a1) continue
      const want = big(b0.remaining) - l.applied
      if (big(a1.remaining) !== want) resid.push(`${b0.reference}: remaining ${a1.remaining} != ${want}`)
      if ((want === 0n) !== (a1.status === 'Paid')) resid.push(`${b0.reference}: status ${a1.status} with remaining ${want}`)
      if (big(a1.version) !== big(b0.version) + 1n) resid.push(`${b0.reference}: version not bumped once`)
    }
    add(
      'residuals',
      resid.length ? 'FAIL' : 'PASS',
      resid.length ? resid.join('; ') : 'after = before − applied for every line; Paid exactly when 0; version +1',
    )

    if (!receipt) add('receipt', 'MISSING', 'plan Settled but receipt missing')
    else {
      const totalsOk = big(receipt.totalApplied) === G && big(receipt.totalPaid) === L
      add('receipt.totals', totalsOk ? 'PASS' : 'FAIL', `receipt G=${receipt.totalApplied} L=${receipt.totalPaid}; recomputed G=${G} L=${L}`)
      const digest = receiptDigest({
        plan: m.plan_hash,
        settledAt: big(receipt.settledAt),
        totalApplied: G,
        totalPaid: L,
        outcome: lines.map((l: { invoiceId: string; applied: bigint }) => ({
          invoiceId: l.invoiceId,
          applied: l.applied,
          remainingAfter: big(byIdAfter.get(l.invoiceId)?.remaining ?? -1),
          versionAfter: big(byIdAfter.get(l.invoiceId)?.version ?? 0),
        })),
      })
      add(
        'receipt.digest',
        digest === receipt.digest ? 'PASS' : 'FAIL',
        digest === receipt.digest ? `receipt digest ${digest.slice(0, 16)}… recomputed` : `recomputed ${digest} != ${receipt.digest}`,
      )
    }
  } else {
    const changed = [...byIdBefore.keys()].filter((id) => byIdAfter.get(id)?.remaining !== byIdBefore.get(id)?.remaining)
    add(
      'no_settlement',
      changed.length ? 'FAIL' : 'PASS',
      changed.length ? `plan ${after.plan_status} but invoices changed` : `plan ${after.plan_status}: no invoice changed`,
    )
  }

  // 5. token movements between the snapshots
  const tb = before.token_balances ?? {}
  const ta = after.token_balances ?? {}
  const moves: string[] = []
  const addrToName = new Map(Object.entries(wallets).map(([k, v]) => [v, k]))
  for (const [addr, n] of net) {
    const name = addrToName.get(addr)
    if (!name || !(name in tb)) continue
    const delta = big(ta[name]) - big(tb[name])
    const expect = settled && n < 0n ? -n : 0n
    // A payer's tokens were already in the vault before the snapshot, so its wallet does not move;
    // withdrawals after cancel/expire are recorded separately in tx.json.
    if (settled && delta !== expect) moves.push(`${name}: wallet Δ ${delta}, expected ${expect}`)
  }
  const contractDelta = big(ta.contract ?? 0) - big(tb.contract ?? 0)
  if (settled && contractDelta !== -L) moves.push(`contract Δ ${contractDelta}, expected ${-L}`)
  if (settled)
    add(
      'token.movements',
      moves.length ? 'FAIL' : 'PASS',
      moves.length
        ? moves.join('; ')
        : L === 0n
          ? 'no wallet or contract balance moved (netting only)'
          : `receivers got exactly their credit; contract paid out ${L}`,
    )
  const liab = big(after.total_liability)
  const bal = big(ta.contract ?? 0)
  add('solvency', bal >= liab ? 'PASS' : 'FAIL', `contract balance ${bal} ≥ total liability ${liab}`)

  // 6. funding: each payer's debit fits what it had available before
  if (settled) {
    const short: string[] = []
    for (const [addr, n] of net) {
      const name = addrToName.get(addr)
      if (n > 0n && name && before.vaults?.[name] && big(before.vaults[name].available) < n) short.push(`${name} needs ${n}`)
    }
    add('funding', short.length ? 'FAIL' : 'PASS', short.length ? short.join('; ') : 'every net debit was covered by available vault funds before approval')
  }

  // 7. optimality for small cases by exhaustive search on the gcd grid
  add(...optimality(plan, G, L))
  return { checks, facts }
}

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b]
  return a < 0n ? -a : a
}

/**
 * All data are multiples of g, and the constraint matrix (capacity + net ≤ budget)
 * is totally unimodular, so an optimum exists on the g-grid. Search it fully
 * when small; otherwise report OPTIMALITY_UNCHECKED.
 */
function optimality(plan: Json, G: bigint, L: bigint): [string, Status, string] {
  const funds: Record<string, string> | undefined = plan.solver?.input?.funds
  const invs: [string, string, string][] | undefined = plan.solver?.input?.invoices
  if (!funds || !invs) return ['optimality', 'UNCHECKED', 'OPTIMALITY_UNCHECKED: solver input not in bundle']
  const caps = invs.map((r) => BigInt(r[2]))
  let g = 0n
  for (const v of [...caps, ...Object.values(funds).map(BigInt)]) g = gcd(g, v)
  if (g === 0n) return ['optimality', 'UNCHECKED', 'OPTIMALITY_UNCHECKED: all zero']
  const steps = caps.map((c) => Number(c / g))
  const size = steps.reduce((p, s) => p * (s + 1), 1)
  if (size > 2_000_000) return ['optimality', 'UNCHECKED', `OPTIMALITY_UNCHECKED: grid of ${size} points too large`]
  let bestG = -1n
  let bestL = 0n
  const x = new Array(steps.length).fill(0)
  for (let k = 0; k < size; k++) {
    let r = k
    for (let i = 0; i < steps.length; i++) {
      x[i] = r % (steps[i] + 1)
      r = Math.floor(r / (steps[i] + 1))
    }
    const bal = new Map<string, bigint>()
    let gg = 0n
    invs.forEach(([d, c], i) => {
      const t = BigInt(x[i]) * g
      gg += t
      bal.set(d, (bal.get(d) ?? 0n) + t)
      bal.set(c, (bal.get(c) ?? 0n) - t)
    })
    let feasible = true
    let ll = 0n
    for (const [w, v] of bal) {
      if (v > BigInt(funds[w] ?? 0)) feasible = false
      if (v > 0n) ll += v
    }
    if (!feasible) continue
    if (gg > bestG || (gg === bestG && ll < bestL)) {
      bestG = gg
      bestL = ll
    }
  }
  const ok = G === bestG && L === bestL
  return [
    'optimality',
    ok ? 'PASS' : 'FAIL',
    `${ok ? 'OPTIMAL' : 'NOT OPTIMAL'}: exhaustive search over ${size} grid points (step ${g}) under the declared budgets gives max G=${bestG}, min L=${bestL}; plan G=${G}, L=${L}`,
  ]
}
