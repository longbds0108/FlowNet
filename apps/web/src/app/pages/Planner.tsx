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
import { WriteButton } from '../WalletActions'
import { useScroller } from '../useScroller'

type Source = 'sample' | 'csv' | 'live'

const SOURCES: { id: Source; label: string }[] = [
  { id: 'sample', label: 'Sample network (synthetic)' },
  { id: 'csv', label: 'Upload a CSV' },
  { id: 'live', label: 'Testnet invoices' },
]

/** Diagram colours: theme tokens (app.css), a dark panel in both themes. */
const D = {
  bg: 'var(--ds-diagram-bg)',
  node: 'var(--ds-diagram-node)',
  line: 'var(--ds-diagram-line)',
  edge: 'var(--ds-diagram-edge)',
  accent: 'var(--ds-diagram-accent)',
  dot: 'var(--ds-diagram-dot)',
  text: 'var(--ds-diagram-text)',
  label: 'var(--ds-diagram-label)',
  muted: 'var(--ds-diagram-muted)',
}

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a)

// Diagram in the style of the architecture sketch: dark boxes with a square marker,
// zones with dashed borders, right-angle connectors that start and end on box edges.
const VIEW_W = 632
const BOX_W = 220
const BOX_H = 56
const ROW = 78
const HEAD = 30
const PAD = 12
const LEFT_X = 24 // owing zone
const RIGHT_X = 356 // owed zone
const ZONE_W = 252
const BAL_W = 584
const MID = 316 // channel between the two zones
const ML = 8 // left margin lane
const MR = 624 // right margin lane

type Zone = 'owing' | 'owed' | 'even'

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

/**
 * Wallets in three zones: owes more (left), is owed more (right, blue, gridded), and
 * balanced (bottom). Each open debt is a right-angle connector. It starts with a filled
 * square at the debtor and ends with a hollow square at the creditor; its amount sits
 * on the longest segment.
 */
function Graph({ title, invoices, amounts }: { title: string; invoices: PlannerInvoice[]; amounts: Record<string, bigint> }) {
  const id = title.replace(/\W/g, '')
  const pairs = pairsOf(invoices, amounts)
  const largest = pairs.reduce((m, p) => (p.amount > m ? p.amount : m), 0n)

  const totals = new Map<string, { owes: bigint; owed: bigint }>()
  const add = (w: string, key: 'owes' | 'owed', v: bigint) => {
    const t = totals.get(w) ?? { owes: 0n, owed: 0n }
    t[key] += v
    totals.set(w, t)
  }
  for (const p of pairs) {
    add(p.debtor, 'owes', p.amount)
    add(p.creditor, 'owed', p.amount)
  }
  const gap = (w: string) => {
    const t = totals.get(w)!
    return t.owes > t.owed ? t.owes - t.owed : t.owed - t.owes
  }
  const byGap = (a: string, b: string) => (gap(a) === gap(b) ? (a < b ? -1 : 1) : gap(b) > gap(a) ? 1 : -1)
  const wallets = [...totals.keys()]
  const owing = wallets.filter((w) => totals.get(w)!.owes > totals.get(w)!.owed).sort(byGap)
  const owed = wallets.filter((w) => totals.get(w)!.owed > totals.get(w)!.owes).sort(byGap)
  const even = wallets.filter((w) => totals.get(w)!.owed === totals.get(w)!.owes).sort()

  const rows = Math.max(owing.length, owed.length, 1)
  const mainH = HEAD + rows * ROW + PAD
  const balH = even.length ? HEAD + even.length * ROW + PAD : 0
  const H = mainH + balH

  const at = new Map<string, { x: number; y: number; zone: Zone }>()
  owing.forEach((w, k) => at.set(w, { x: LEFT_X + 16, y: HEAD + k * ROW, zone: 'owing' }))
  owed.forEach((w, k) => at.set(w, { x: RIGHT_X + 16, y: HEAD + k * ROW, zone: 'owed' }))
  even.forEach((w, k) => at.set(w, { x: LEFT_X + 16, y: mainH + HEAD + k * ROW, zone: 'even' }))

  /** Right-angle route from debtor to creditor, as points. idx spreads parallel routes apart. */
  const routeOf = (debtor: string, creditor: string, idx: number): [number, number][] => {
    const a = at.get(debtor)!
    const b = at.get(creditor)!
    const ay = a.y + BOX_H / 2
    const by = b.y + BOX_H / 2
    if ((a.zone === 'owing' && b.zone === 'owed') || (a.zone === 'owed' && b.zone === 'owing')) {
      const mx = MID + ((idx % 7) - 3) * 5
      const sx = a.zone === 'owing' ? a.x + BOX_W : a.x
      const ex = b.zone === 'owed' ? b.x : b.x + BOX_W
      return [
        [sx, ay],
        [mx, ay],
        [mx, by],
        [ex, by],
      ]
    }
    // Same zone, or a balanced wallet: go around the outside of the diagram.
    const right = a.zone === 'owed' || b.zone === 'owed'
    const mx = right ? MR - (idx % 4) * 3 : ML + (idx % 4) * 3
    const sx = right ? a.x + BOX_W : a.x
    const ex = right ? b.x + BOX_W : b.x
    return [
      [sx, ay],
      [mx, ay],
      [mx, by],
      [ex, by],
    ]
  }

  const zoneBox = (x: number, y: number, w: number, h: number, label: string, tone: 'gray' | 'blue') => (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="6"
        fill={tone === 'blue' ? `url(#grid-${id})` : 'none'}
        style={{ stroke: tone === 'blue' ? D.accent : D.line }}
        strokeOpacity={tone === 'blue' ? 0.55 : 1}
        strokeDasharray={tone === 'blue' ? '5 4' : undefined}
      />
      <text x={x + 12} y={y + 18} fontSize="12" style={{ fill: tone === 'blue' ? D.accent : D.edge }} fontFamily="inherit">
        {label}
      </text>
    </g>
  )

  return (
    <figure className="planner-graph">
      <figcaption className="muted">{title}</figcaption>
      <svg viewBox={`0 0 ${VIEW_W} ${H}`} role="img" aria-label={`${title}: ${pairs.length} open debts between ${wallets.length} wallets`}>
        <defs>
          <pattern id={`grid-${id}`} width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" style={{ stroke: D.accent }} strokeOpacity="0.08" />
          </pattern>
        </defs>
        {owing.length > 0 && zoneBox(LEFT_X, 6, ZONE_W, mainH - 12, 'Owes more', 'gray')}
        {owed.length > 0 && zoneBox(RIGHT_X, 6, ZONE_W, mainH - 12, 'Is owed more', 'blue')}
        {even.length > 0 && zoneBox(LEFT_X, mainH + 6, BAL_W, balH - 12, 'Balanced', 'gray')}
        {pairs.map((p, idx) => {
          const pts = routeOf(p.debtor, p.creditor, idx)
          const d = pts.map(([x, y], k) => `${k === 0 ? 'M' : 'L'}${x} ${y}`).join(' ')
          // Label on the longest segment.
          let best = -1
          let mid: [number, number] = pts[0]
          for (let k = 0; k < pts.length - 1; k++) {
            const len = Math.abs(pts[k + 1][0] - pts[k][0]) + Math.abs(pts[k + 1][1] - pts[k][1])
            if (len > best) {
              best = len
              mid = [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2]
            }
          }
          const label = formatAmountShort(p.amount)
          const lw = label.length * 6.2 + 8
          // Keep the label inside the drawing, even on the margin lanes.
          const labelX = Math.min(Math.max(mid[0], lw / 2 + 2), VIEW_W - lw / 2 - 2)
          const width = 1 + 1.5 * Math.sqrt(Number(p.amount) / Number(largest))
          const [sx, sy] = pts[0]
          const [ex, ey] = pts[pts.length - 1]
          return (
            <g key={`${p.debtor}>${p.creditor}`}>
              <path d={d} fill="none" style={{ stroke: D.edge }} strokeOpacity="0.75" strokeWidth={width.toFixed(2)} strokeLinejoin="round">
                <title>{`${short(p.debtor)} → ${short(p.creditor)}: ${formatAmount(p.amount)} FUSD`}</title>
              </path>
              <rect x={sx - 3} y={sy - 3} width="6" height="6" style={{ fill: D.dot }} />
              <rect x={ex - 3} y={ey - 3} width="6" height="6" style={{ fill: D.bg, stroke: D.dot }} strokeWidth="1.2" />
              <rect x={labelX - lw / 2} y={mid[1] - 8} width={lw} height="16" rx="3" style={{ fill: D.bg, stroke: D.line }} />
              <text x={labelX} y={mid[1] + 4} textAnchor="middle" fontSize="11" style={{ fill: D.label }} fontFamily="var(--font-mono)">
                {label}
              </text>
            </g>
          )
        })}
        {[...at].map(([w, p]) => {
          const t = totals.get(w)!
          return (
            <g key={w}>
              <rect x={p.x} y={p.y} width={BOX_W} height={BOX_H} rx="4" style={{ fill: D.node, stroke: D.line }} />
              {p.zone === 'owed' ? (
                <rect x={p.x + 12} y={p.y + 12} width="7" height="7" style={{ fill: D.accent }} />
              ) : (
                <rect x={p.x + 12.5} y={p.y + 12.5} width="6" height="6" fill="none" style={{ stroke: D.edge }} />
              )}
              <text x={p.x + 26} y={p.y + 20} fontSize="13" style={{ fill: D.text }} fontFamily="inherit">
                {short(w)}
              </text>
              <text x={p.x + 26} y={p.y + 39} fontSize="11" style={{ fill: D.muted }} fontFamily="inherit">
                {`owes ${formatAmountShort(t.owes)} · owed ${formatAmountShort(t.owed)}`}
              </text>
            </g>
          )
        })}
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
  const sourceBar = useScroller<HTMLDivElement>(source)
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
        <div className="seg" role="radiogroup" aria-label="Invoice source" ref={sourceBar}>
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
                <Stat label="Cleared (G)" hero>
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
                <Graph title="Before" invoices={invoices} amounts={before} />
                <Graph title="After all plans" invoices={invoices} amounts={result.leftover} />
              </div>
              <p className="muted">
                Each box shows what the wallet owes and is owed. ■ pays, □ receives. Line width follows the amount, relative to the largest pair.
              </p>
            </Card>

            <Card title="Plans in execution order">
              {result.plans.length === 0 ? null : (
                <div className="mlist-host">
                  <ul className="mlist" aria-label="Plans in execution order">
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
                        <li key={p.order} className="mcard">
                          <div className="mcard__body">
                            <span className="mcard__line">
                              <span className="mcard__title">
                                Plan {p.order} <span className="mono muted">{p.members.map(short).join(', ')}</span>
                              </span>
                              <span className="muted nowrap">{p.lines.length} lines</span>
                            </span>
                            <span className="mcard__line">
                              <span className="num">
                                <Amount units={p.cleared} /> cleared
                              </span>
                              <span className="num muted">
                                <Amount units={p.funding} /> vault cash
                              </span>
                            </span>
                            <span className="mcard__line mcard__meta">
                              <span className="mcard__title">{p.funding > 0n ? 'Needs vault cash' : 'Netting only'}</span>
                              <WriteButton
                                size="sm"
                                hint={false}
                                purpose="propose this plan"
                                unavailable={!liveMode}
                                disabled={!!reason || !canSign}
                                title={reason ?? undefined}
                                onClick={() => propose(p)}
                              >
                                Propose
                              </WriteButton>
                            </span>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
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
                              <td data-label="Plan" className="num">
                                {p.order}
                              </td>
                              <td data-label="Wallets" className="mono">
                                {p.members.map(short).join(', ')}
                              </td>
                              <td data-label="Lines" className="num">
                                {p.lines.length}
                              </td>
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
                                <WriteButton
                                  size="sm"
                                  hint={false}
                                  purpose="propose this plan"
                                  unavailable={!liveMode}
                                  disabled={!!reason || !canSign}
                                  title={reason ?? undefined}
                                  onClick={() => propose(p)}
                                >
                                  Propose
                                </WriteButton>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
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
