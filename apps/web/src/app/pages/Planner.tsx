/**
 * /planner: cut a whole invoice network into plans that each fit one contract
 * call (4 wallets, 6 lines, 3 receivers), in execution order. Propose is offered
 * only for live Testnet invoices, one plan at a time, and only when that plan's
 * invoices are ready for it on chain.
 */
import { useMemo, useState } from 'react'
import {
  formatAmount,
  formatAmountShort,
  parseAmount,
  planHash,
  planNetwork,
  previewCsv,
  randomNonce,
  sc,
  type PlannedPlan,
  type PlannerInvoice,
  type PlannerResult,
} from '@flownet/schema'

import { DEPLOYMENT, LIMITS } from '../config'
import { nowSec, useInvoices } from '../data'
import { sampleInvoices, SAMPLE_WALLETS } from '../../data/plannerSample'
import { navigate } from '../router'
import { useWallet, useChain } from '../state'
import { useTx } from '../tx'
import { alias, Amount, Card, Empty, Notice, PageHead, Stat } from '../ui'

type Source = 'sample' | 'csv' | 'live'

const SOURCES: { id: Source; label: string }[] = [
  { id: 'sample', label: 'Sample network (synthetic)' },
  { id: 'csv', label: 'Upload a CSV' },
  { id: 'live', label: 'Testnet invoices' },
]

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a)

/** Circle layout for the before/after drawing. */
function positions(wallets: string[]) {
  const n = Math.max(wallets.length, 1)
  return new Map(
    wallets.map((w, k) => {
      const a = (2 * Math.PI * k) / n - Math.PI / 2
      return [w, { x: 150 + 118 * Math.cos(a), y: 150 + 118 * Math.sin(a) }] as const
    }),
  )
}

const NODE_R = 15

/** Outstanding amount per directed pair (debtor → creditor), summed over invoices. */
function pairsOf(invoices: PlannerInvoice[], amounts: Record<string, bigint>) {
  const sums = new Map<string, { debtor: string; creditor: string; amount: bigint }>()
  for (const i of invoices) {
    const left = amounts[i.id] ?? 0n
    if (left <= 0n) continue
    const key = `${i.debtor}>${i.creditor}`
    const cur = sums.get(key)
    if (cur) cur.amount += left
    else sums.set(key, { debtor: i.debtor, creditor: i.creditor, amount: left })
  }
  return [...sums.values()]
}

function Graph({
  title,
  invoices,
  amounts,
  pos,
}: {
  title: string
  invoices: PlannerInvoice[]
  amounts: Record<string, bigint>
  pos: Map<string, { x: number; y: number }>
}) {
  const markerId = `arrow-${title.replace(/\W/g, '')}`
  const pairs = pairsOf(invoices, amounts)
  const largest = pairs.reduce((m, p) => (p.amount > m ? p.amount : m), 0n)
  return (
    <figure className="planner-graph">
      <figcaption className="muted">{title}</figcaption>
      <svg viewBox="0 0 300 300" role="img" aria-label={`${title}: ${pairs.length} debtor → creditor pairs still open`}>
        <defs>
          {/* Fixed arrowhead size: userSpaceOnUse keeps it from scaling with the line width. */}
          <marker id={markerId} viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M0 0L10 5L0 10z" fill="currentColor" fillOpacity="0.6" />
          </marker>
        </defs>
        {pairs.map((p) => {
          const a = pos.get(p.debtor)!
          const b = pos.get(p.creditor)!
          const dx = b.x - a.x
          const dy = b.y - a.y
          const len = Math.hypot(dx, dy)
          if (len === 0) return null
          const ux = dx / len
          const uy = dy / len
          // Start and end just outside the circles, so arrowheads sit on the edge of the node.
          const sx = a.x + ux * (NODE_R + 2)
          const sy = a.y + uy * (NODE_R + 2)
          const ex = b.x - ux * (NODE_R + 4)
          const ey = b.y - uy * (NODE_R + 4)
          // A gentle bend. A→B and B→A bend to opposite sides, so a pair of opposite debts stays readable.
          const bend = 0.14 * len
          const cx = (sx + ex) / 2 - uy * bend
          const cy = (sy + ey) / 2 + ux * bend
          const width = 1 + 2.5 * Math.sqrt(Number(p.amount) / Number(largest))
          return (
            <path
              key={`${p.debtor}>${p.creditor}`}
              d={`M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={width.toFixed(2)}
              strokeOpacity={0.4}
              markerEnd={`url(#${markerId})`}
            >
              <title>{`${short(p.debtor)} → ${short(p.creditor)}: ${formatAmount(p.amount)} FUSD`}</title>
            </path>
          )
        })}
        {[...pos].map(([w, p]) => (
          <g key={w}>
            <circle cx={p.x} cy={p.y} r={NODE_R} fill="var(--surface, #fff)" stroke="currentColor" />
            <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="9" fill="currentColor">
              {short(w).slice(0, 6)}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  )
}

function parseLiquidity(text: string): bigint | null {
  try {
    const v = parseAmount(text)
    return v >= 0n ? v : null
  } catch {
    return null
  }
}

export default function Planner() {
  const w = useWallet()
  const chain = useChain()
  const tx = useTx()
  const { all } = useInvoices()
  const [source, setSource] = useState<Source>('sample')
  const [liquidityText, setLiquidityText] = useState('0')
  /** Per-wallet liquidity as typed. An empty entry means the default above. */
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [csvRows, setCsvRows] = useState<PlannerInvoice[] | null>(null)
  const [csvErrors, setCsvErrors] = useState(0)
  const [csvName, setCsvName] = useState('')
  const [search, setSearch] = useState<'greedy' | 'milp'>('greedy')

  const liquidity = parseLiquidity(liquidityText)

  const invoices: PlannerInvoice[] = useMemo(() => {
    if (source === 'sample') return sampleInvoices
    if (source === 'csv') return csvRows ?? []
    return all
      .filter((i) => (i.status === 'Open' || i.status === 'Partial') && i.lockPlan === null && i.remaining > 0n)
      .map((i) => ({ id: i.id, debtor: i.debtor, creditor: i.creditor, remaining: i.remaining, version: i.version }))
  }, [source, csvRows, all])

  const wallets = useMemo(() => [...new Set(invoices.flatMap((i) => [i.debtor, i.creditor]))].sort(), [invoices])
  const badOverride = wallets.some((x) => overrides[x]?.trim() && parseLiquidity(overrides[x]) === null)
  const funds = useMemo(
    () =>
      Object.fromEntries(
        wallets.map((x) => {
          const typed = overrides[x]?.trim()
          const v = typed ? parseLiquidity(typed) : liquidity
          // parseAmount already returns 10^-7 units; multiplying again would give 10^7 times too much cash.
          return [x, v ?? 0n]
        }),
      ),
    [wallets, overrides, liquidity],
  )
  const ready = liquidity !== null && !badOverride
  const result: PlannerResult | null = useMemo(() => (ready ? planNetwork(invoices, funds, undefined, { search }) : null), [invoices, funds, ready, search])
  const pos = useMemo(() => positions(wallets), [wallets])
  const totalFace = invoices.reduce((s, i) => s + i.remaining, 0n)
  const before = Object.fromEntries(invoices.map((i) => [i.id, i.remaining]))

  const onFile = async (file: File) => {
    const text = await file.text()
    const preview = previewCsv(text, { asset: DEPLOYMENT.asset.code })
    setCsvName(file.name)
    setCsvErrors(preview.errors.length)
    setCsvRows(
      preview.accepted.map((r) => ({
        id: r.reference,
        debtor: r.debtor,
        creditor: r.creditor,
        remaining: r.amount,
        version: 0n,
      })),
    )
  }

  const liveMode = source === 'live'
  const canSign = liveMode && w.canSign && !!w.address && !chain.error

  /** Proposing a plan needs its invoices exactly as planned: unlocked and at the expected version. */
  const readyFor = (planLines: { invoiceId: string; expectedVersion: bigint }[]) => {
    const byId = new Map(all.map((i) => [i.id, i]))
    return planLines.every((l) => {
      const inv = byId.get(l.invoiceId)
      return !!inv && inv.lockPlan === null && inv.version === l.expectedVersion
    })
  }

  const propose = (plan: PlannedPlan) => {
    if (!w.address || !result) return
    const nonce = randomNonce()
    const expiresAt = nowSec() + 1800n
    const lines = plan.lines.map((l) => ({ invoiceId: l.invoiceId, expectedVersion: l.expectedVersion, applied: l.applied }))
    const hash = planHash({
      networkId: DEPLOYMENT.network_id,
      contract: DEPLOYMENT.flownet_contract_id,
      token: DEPLOYMENT.expected_sac_id,
      proposer: w.address,
      nonce,
      expiresAt,
      lines,
    })
    tx.run({
      title: `Propose plan ${plan.order} of ${result!.plans.length}`,
      method: 'propose',
      args: [sc.address(w.address), sc.bytes32(nonce), sc.planLines(lines), sc.u64(expiresAt)],
      summary: [
        ['Plan hash (computed here)', <span className="mono break">{hash}</span>],
        ['Wallets', `${plan.members.length}: ${plan.members.map(short).join(', ')}`],
        ['Lines', `${lines.length} invoice(s), sorted by invoice ID`],
        ['Clears', <Amount units={plan.cleared} full />],
        ['Cash out of the vault', <Amount units={plan.funding} full />],
      ],
      statement:
        'Proposing locks no money and no invoice. Every participant must approve this exact hash before it can settle. Later plans in this list are proposed only after this one settles.',
      onConfirmed: () => navigate(`/settlements/${hash}`),
    })
  }

  return (
    <>
      <PageHead
        title="Planner"
        lead="Cut a whole invoice network into plans that each fit one contract call (4 wallets, 6 lines, 3 receivers), in the order they should run. Each plan is balanced and uses only the liquidity left after the plans before it."
      />

      <Card title="Network">
        <div className="seg" role="radiogroup" aria-label="Invoice source">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              role="radio"
              aria-checked={source === s.id}
              className={`seg__btn ${source === s.id ? 'is-active' : ''}`}
              onClick={() => setSource(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {source === 'sample' && (
          <Notice tone="info">
            Synthetic sample: {SAMPLE_WALLETS.length} invented wallets (W01–W08) and {sampleInvoices.length} invoices. Not real companies, not on Testnet, not a
            benchmark.
          </Notice>
        )}
        {source === 'csv' && (
          <>
            <input
              className="input"
              type="file"
              accept=".csv,text/csv"
              aria-label="Planner CSV file"
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
            <p className="muted">
              Same format as /invoices: reference,debtor,creditor,amount,asset,due_at,partial_ok.{' '}
              {csvName && (
                <>
                  Loaded {csvName}: {csvRows?.length ?? 0} accepted row(s), {csvErrors} row(s) with errors skipped.
                </>
              )}
            </p>
            <p className="field-hint">Uploaded invoices are planned in this browser only. They are not on chain, so they cannot be proposed here.</p>
          </>
        )}
        {source === 'live' && (
          <p className="muted">
            Open and partially settled invoices on this contract that no plan currently holds. Plans can be proposed from this list, one at a time.
          </p>
        )}

        <div className="seg" role="radiogroup" aria-label="Plan search">
          <button
            role="radio"
            aria-checked={search === 'greedy'}
            className={`seg__btn ${search === 'greedy' ? 'is-active' : ''}`}
            onClick={() => setSearch('greedy')}
          >
            Greedy
          </button>
          <button
            role="radio"
            aria-checked={search === 'milp'}
            className={`seg__btn ${search === 'milp' ? 'is-active' : ''}`}
            onClick={() => setSearch('milp')}
          >
            MILP-assisted
          </button>
        </div>
        <p className="field-hint">
          {search === 'greedy'
            ? 'Greedy: every group of up to four wallets around each seed, each solved exactly.'
            : 'MILP-assisted: a mixed-integer program (javascript-lp-solver) also proposes the wallet group for the best-connected seeds. Every plan is still solved exactly with bigint arithmetic. Estimate only: not a proof of the best plan.'}
        </p>

        <div className="field-row">
          <label htmlFor="liquidity">Liquidity available to each wallet (FUSD)</label>
          <input
            id="liquidity"
            className="input input--sm mono"
            inputMode="decimal"
            value={liquidityText}
            onChange={(e) => setLiquidityText(e.target.value)}
            aria-invalid={liquidity === null}
          />
          {liquidity === null && <span className="field-hint">Enter a number such as 0 or 2.5.</span>}
        </div>
        {wallets.length > 0 && (
          <details className="planner-budgets">
            <summary>Per-wallet liquidity (optional)</summary>
            <p className="field-hint">Leave a field empty to use the default above. Each wallet's cash is used by every plan that needs it, in order.</p>
            <div className="planner-budgets__grid">
              {wallets.map((x) => (
                <label key={x} className="planner-budgets__cell">
                  <span className="mono">{alias(x) ?? `${x.slice(0, 5)}…${x.slice(-3)}`}</span>
                  <input
                    className="input input--sm mono"
                    inputMode="decimal"
                    placeholder={liquidityText}
                    aria-label={`Liquidity for ${x}`}
                    value={overrides[x] ?? ''}
                    aria-invalid={!!overrides[x]?.trim() && parseLiquidity(overrides[x]) === null}
                    onChange={(e) => setOverrides((o) => ({ ...o, [x]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            {badOverride && <span className="field-hint">A per-wallet value must be a number such as 0 or 2.5.</span>}
          </details>
        )}
      </Card>

      {invoices.length === 0 ? (
        <Empty title={source === 'live' ? 'No open invoice on this contract.' : 'No invoices loaded.'}>
          {source === 'live' ? 'Create and accept invoices on the Invoices page first.' : 'Upload a CSV or switch to the sample.'}
        </Empty>
      ) : (
        result && (
          <>
            <Card title="Result">
              <dl className="stats">
                <Stat label="Plans, in order">{result.plans.length}</Stat>
                <Stat label="Cleared (G)">
                  <Amount units={result.cleared} />
                </Stat>
                <Stat label="Vault cash needed (L)">
                  <Amount units={result.funding} />
                </Stat>
                <Stat label="Still outstanding">
                  <Amount units={totalFace - result.cleared} />
                </Stat>
              </dl>
              <p className="muted">
                {totalFace === 0n ? (
                  ''
                ) : (
                  <>
                    {((Number(result.cleared) / Number(totalFace)) * 100).toFixed(0)}% of {formatAmountShort(totalFace)} FUSD cleared.{' '}
                  </>
                )}
                Greedy and exact per group: each plan is the best group the planner can find, not a proof of the best network-wide result.
              </p>
              {result.plans.length === 0 && (
                <Notice tone="warn">No group can clear anything with this liquidity. Raise the liquidity or change the network.</Notice>
              )}
            </Card>

            <Card title="Before and after">
              <div className="planner-graphs">
                <Graph title="Before" invoices={invoices} amounts={before} pos={pos} />
                <Graph title="After all plans" invoices={invoices} amounts={result.leftover} pos={pos} />
              </div>
              <p className="muted">Arrows point from debtor to creditor. Each pair is one line; its width follows the outstanding amount, relative to the largest pair.</p>
            </Card>

            <Card title="Plans in execution order">
              {result.plans.length === 0 ? null : (
                <div className="table-wrap">
                  <table className="table table--cards">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Wallets</th>
                        <th className="num">Lines</th>
                        <th className="num">Cleared</th>
                        <th className="num">Vault cash</th>
                        <th>Funded by</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.plans.map((p) => {
                        const ready = liveMode && readyFor(p.lines)
                        const mine = !!w.address && p.members.includes(w.address)
                        const reason = !liveMode
                          ? 'Only live Testnet invoices can be proposed.'
                          : !w.canSign
                            ? 'Connect a Testnet wallet to propose.'
                            : !mine
                              ? 'Your wallet is not in this plan.'
                              : !ready
                                ? 'Not ready: earlier plans on these invoices must settle first.'
                                : null
                        return (
                          <tr key={p.order}>
                            <td data-label="Plan" className="num">{p.order}</td>
                            <td data-label="Wallets" className="mono">{p.members.map(short).join(', ')}</td>
                            <td data-label="Lines" className="num">{p.lines.length}</td>
                            <td data-label="Cleared" className="num">
                              <Amount units={p.cleared} />
                            </td>
                            <td data-label="Vault cash" className="num">
                              <Amount units={p.funding} />
                            </td>
                            <td data-label="Funded by" className="mono">
                              {Object.entries(p.fundingBy)
                                .filter(([, v]) => v > 0n)
                                .map(([m, v]) => `${short(m)} ${formatAmount(v)}`)
                                .join(', ') || 'nothing (netting only)'}
                            </td>
                            <td>
                              <button
                                className="btn btn--primary btn--sm"
                                disabled={!!reason || !canSign}
                                title={reason ?? undefined}
                                onClick={() => propose(p)}
                              >
                                Propose
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="muted">
                Limits per plan: {LIMITS.maxMembers} wallets, {LIMITS.maxLines} lines, 3 receivers. Every plan is checked by the same contract validation when
                you propose it.
              </p>
              {!liveMode && result.plans.length > 0 && (
                <p className="field-hint">Only live Testnet invoices can be proposed. Sample and CSV plans are for planning only.</p>
              )}
            </Card>
          </>
        )
      )}
    </>
  )
}
