import { useEffect, useMemo, useState } from 'react'
import {
  components,
  formatAmount,
  parseAmount,
  planHash,
  randomNonce,
  sc,
  solve,
  sortLines,
  splitEligible,
  UNIT,
  walletChanges,
  type InvoiceView,
  type PlanLine,
} from '@flownet/schema'

import { getVault } from '../chain'
import { DEPLOYMENT, LIMITS } from '../config'
import { nowSec, referenceOf, useInvoices } from '../data'
import { navigate } from '../router'
import { useWallet } from '../state'
import { useTx } from '../tx'
import { alias, Amount, Card, Empty, Notice, PageHead, Short, StatusBadge, time } from '../ui'
import { WriteButton } from '../WalletActions'
import { useScroller } from '../useScroller'

/** Spec §2 fixture, labelled as a simulation: never touches the network. */
const FIXTURE: InvoiceView[] = [
  { id: 'I1', creditor: 'B', debtor: 'A', face: 10n * UNIT, remaining: 10n * UNIT, dueAt: 0n, partialOk: true, version: 2n, status: 'Open', lockPlan: null },
  { id: 'I2', creditor: 'C', debtor: 'B', face: 8n * UNIT, remaining: 8n * UNIT, dueAt: 0n, partialOk: true, version: 2n, status: 'Open', lockPlan: null },
  { id: 'I3', creditor: 'A', debtor: 'C', face: 7n * UNIT, remaining: 7n * UNIT, dueAt: 0n, partialOk: true, version: 2n, status: 'Open', lockPlan: null },
]

/** Simulation only: A starts with 1 unit as in the starter fixture; caps are arbitrary slider limits. */
const FIXTURE_BUDGETS: Record<string, bigint> = { A: UNIT, B: 0n, C: 0n }
const FIXTURE_AVAILABLE: Record<string, bigint> = { A: 30n * UNIT, B: 30n * UNIT, C: 30n * UNIT }

const WINDOWS = [
  { s: 300, label: '5 minutes' },
  { s: 1800, label: '30 minutes (default)' },
  { s: 7200, label: '2 hours' },
  { s: 86400, label: '24 hours' },
].filter((w) => w.s >= LIMITS.minWindow && w.s <= LIMITS.maxWindow)

const name = (a: string) => (a.length === 1 ? a : (alias(a) ?? `${a.slice(0, 5)}…${a.slice(-3)}`))
const label = (inv: InvoiceView) => (inv.id.length < 4 ? inv.id : (referenceOf(inv.id) ?? `${inv.id.slice(0, 8)}…`))

function BudgetInput({ who, value, max, onChange }: { who: string; value: bigint; max: bigint; onChange: (v: bigint) => void }) {
  const [draft, setDraft] = useState(formatAmount(value))
  const [seen, setSeen] = useState(value)
  const [err, setErr] = useState<string | null>(null)
  if (seen !== value) {
    // the slider or a group change moved the value: show it in the text box
    setSeen(value)
    setDraft(formatAmount(value))
  }
  const step = UNIT / 10n
  const id = `budget-${who}`
  return (
    <div className="budget">
      <label htmlFor={id} className="budget__who">
        {name(who)}
      </label>
      <input
        type="range"
        min={0}
        max={Number(max / step)}
        step={1}
        value={Number((value > max ? max : value) / step)}
        onChange={(e) => onChange(BigInt(e.target.value) * step)}
        aria-label={`Budget for ${name(who)}`}
        aria-valuetext={`${formatAmount(value)} ${DEPLOYMENT.asset.code}`}
        disabled={max === 0n}
      />
      <input
        id={id}
        className="input input--sm mono"
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          try {
            const v = parseAmount(draft)
            if (v > max) throw new Error(`at most ${formatAmount(max)}`)
            setErr(null)
            onChange(v)
          } catch (x) {
            setErr((x as Error).message)
          }
        }}
        aria-invalid={!!err}
      />
      <span className="budget__max muted">
        max <Amount units={max} code={false} />
      </span>
      {err && <span className="field-error">{err}</span>}
    </div>
  )
}

export default function Simulator() {
  const w = useWallet()
  const tx = useTx()
  const { all } = useInvoices()
  const [source, setSource] = useState<'testnet' | 'fixture'>('testnet')
  const [groupIdx, setGroupIdx] = useState(0)
  const groupBar = useScroller<HTMLDivElement>(groupIdx)
  const [liveBudgets, setLiveBudgets] = useState<Record<string, bigint>>({})
  const [liveAvailable, setAvailable] = useState<Record<string, bigint>>({})
  const [fixtureBudgets, setFixtureBudgets] = useState<Record<string, bigint>>(FIXTURE_BUDGETS)
  const [windowS, setWindowS] = useState(1800)

  const now = nowSec()
  const split = useMemo(() => splitEligible(all, now), [all, now])
  const groups = useMemo(() => components(split.eligible).sort((a, b) => b.length - a.length), [split.eligible])
  const live = source === 'testnet'
  const leftOut = split.excluded.filter((x) => x.reason !== 'paid' && x.reason !== 'voided' && x.reason !== 'rejected')
  const budgets = live ? liveBudgets : fixtureBudgets
  const setBudgets = live ? setLiveBudgets : setFixtureBudgets
  const available = live ? liveAvailable : FIXTURE_AVAILABLE
  const group = useMemo(() => (live ? (groups[Math.min(groupIdx, Math.max(groups.length - 1, 0))] ?? []) : FIXTURE), [live, groups, groupIdx])
  const members = useMemo(() => [...new Set(group.flatMap((i) => [i.debtor, i.creditor]))].sort(), [group])
  const memberKey = members.join(',')

  // Testnet: budgets default to (and are capped by) what each wallet has available in the vault.
  useEffect(() => {
    if (!live) return
    let alive = true
    Promise.all(
      members.map((m) =>
        getVault(m)
          .then((v) => [m, v.available] as const)
          .catch(() => [m, 0n] as const),
      ),
    ).then((rows) => {
      if (!alive) return
      setAvailable(Object.fromEntries(rows))
      setLiveBudgets(Object.fromEntries(rows))
    })
    return () => {
      alive = false
    }
  }, [live, memberKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const result = useMemo(() => {
    if (group.length === 0) return null
    const funds = Object.fromEntries(members.map((m) => [m, budgets[m] ?? 0n]))
    try {
      return solve(
        group.map((i) => [i.debtor, i.creditor, i.remaining] as const),
        funds,
      )
    } catch {
      return null
    }
  }, [group, members, budgets])

  const total = group.reduce((s, i) => s + i.remaining, 0n)
  const lines: PlanLine[] = result
    ? sortLines(group.map((i, k) => ({ invoiceId: i.id, expectedVersion: i.version, applied: result.applied[k] })).filter((l) => l.applied > 0n))
    : []
  const byId = new Map(group.map((i) => [i.id, i]))
  const changes = result ? walletChanges(lines, byId) : []
  const canPropose =
    live &&
    w.canSign &&
    !!w.address &&
    members.includes(w.address) &&
    !!result &&
    result.cleared > 0n &&
    lines.length <= LIMITS.maxLines &&
    members.length <= LIMITS.maxMembers

  const compare = useMemo(() => {
    if (group.length === 0) return []
    const levels = new Set<bigint>([0n])
    for (const m of members) levels.add(budgets[m] ?? 0n)
    return members
      .flatMap((m) => [...levels].map((lv) => ({ m, lv })))
      .slice(0, 8)
      .map(({ m, lv }) => {
        const funds = Object.fromEntries(members.map((x) => [x, x === m ? lv : (budgets[x] ?? 0n)]))
        try {
          const r = solve(
            group.map((i) => [i.debtor, i.creditor, i.remaining] as const),
            funds,
          )
          return { m, lv, G: r.cleared, L: r.netFunding }
        } catch {
          return null
        }
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
  }, [group, members, budgets])

  const propose = () => {
    if (!w.address || !result) return
    const nonce = randomNonce()
    const expiresAt = nowSec() + BigInt(windowS)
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
      title: 'Propose settlement plan',
      method: 'propose',
      args: [sc.address(w.address), sc.bytes32(nonce), sc.planLines(lines), sc.u64(expiresAt)],
      summary: [
        ['Plan hash (computed here)', <span className="mono break">{hash}</span>],
        ['Lines', `${lines.length} invoice(s), sorted by invoice ID`],
        ['Clears', <Amount units={result.cleared} full />],
        ['Cash out of the vault', <Amount units={result.netFunding} full />],
        ['Expires', `${time(expiresAt)} (${windowS / 60} min)`],
      ],
      statement:
        'Proposing locks no money and no invoice. Every participant, including wallets with a net of 0, must approve this exact hash before anyone can settle it.',
      onConfirmed: () => navigate(`/settlements/${hash}`),
    })
  }

  return (
    <>
      <PageHead
        title="Simulator"
        lead="Choose a budget per wallet and see what the reference solver can clear. Everything here is a preview: nothing is sent until you press Propose and sign."
        actions={
          <div className="seg" role="radiogroup" aria-label="Data source">
            <button role="radio" aria-checked={live} className={`seg__btn ${live ? 'is-active' : ''}`} onClick={() => setSource('testnet')}>
              Testnet invoices
            </button>
            <button role="radio" aria-checked={!live} className={`seg__btn ${!live ? 'is-active' : ''}`} onClick={() => setSource('fixture')}>
              10/8/7 simulation
            </button>
          </div>
        }
      />
      {!live && (
        <Notice tone="warn">
          <strong>Simulation.</strong> Fixture from the spec (A owes B 10, B owes C 8, C owes A 7). Not on chain; no wallet needed.
        </Notice>
      )}

      {live && groups.length > 1 && (
        <div className="tabs" role="tablist" aria-label="Independent groups" ref={groupBar}>
          {groups.map((g, k) => (
            <button key={k} role="tab" aria-selected={groupIdx === k} className={`tab ${groupIdx === k ? 'is-active' : ''}`} onClick={() => setGroupIdx(k)}>
              Group {k + 1} · {g.length} inv.
            </button>
          ))}
        </div>
      )}

      {group.length === 0 ? (
        <Card>
          <Empty
            title="No eligible invoices on Testnet right now."
            action={
              <button className="btn btn--ghost btn--sm" onClick={() => setSource('fixture')}>
                Open the 10/8/7 simulation
              </button>
            }
          >
            An invoice is eligible when it is confirmed, due, not disputed, not locked by another plan and allows partial settlement.
          </Empty>
        </Card>
      ) : (
        <div className="sim-layout">
          <Card
            title="Budgets"
            actions={
              <button className="link-btn" onClick={() => setBudgets(live ? available : FIXTURE_BUDGETS)}>
                Reset
              </button>
            }
          >
            <p className="muted">
              {live
                ? 'Capped by each wallet’s available vault balance. Approval later locks exactly the plan’s debit, never the whole budget.'
                : 'Any budget from 0 to 30.'}
            </p>
            {members.map((m) => (
              <BudgetInput key={m} who={m} value={budgets[m] ?? 0n} max={available[m] ?? 0n} onChange={(v) => setBudgets({ ...budgets, [m]: v })} />
            ))}
          </Card>

          <Card title="Result">
            {result ? (
              <>
                <dl className="stats">
                  <div className="stat stat--hero">
                    <dt className="stat__label">Cleared (G)</dt>
                    <dd className="stat__value">
                      <Amount units={result.cleared} />
                    </dd>
                    <dd className="stat__hint">
                      of <Amount units={total} /> · {total ? Number((result.cleared * 10000n) / total) / 100 : 0}%
                    </dd>
                  </div>
                  <div className="stat">
                    <dt className="stat__label">Cash through vault (L)</dt>
                    <dd className="stat__value">
                      <Amount units={result.netFunding} />
                    </dd>
                  </div>
                  <div className="stat">
                    <dt className="stat__label">Left outstanding</dt>
                    <dd className="stat__value">
                      <Amount units={total - result.cleared} />
                    </dd>
                  </div>
                </dl>
                <div className="table-wrap">
                  <table className="table">
                    <caption>Per invoice: before, applied, after</caption>
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Debtor → Creditor</th>
                        <th className="num">Before</th>
                        <th className="num">Apply</th>
                        <th className="num">After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.map((i, k) => (
                        <tr key={i.id}>
                          <td className="mono">{label(i)}</td>
                          <td>
                            {name(i.debtor)} → {name(i.creditor)}
                          </td>
                          <td className="num">
                            <Amount units={i.remaining} code={false} />
                          </td>
                          <td className="num">
                            <Amount units={result.applied[k]} code={false} />
                          </td>
                          <td className="num">
                            <Amount units={result.residual[k]} code={false} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="change-list">
                  {changes.map((c) => (
                    <li key={c.address}>
                      <strong>{name(c.address)}</strong>{' '}
                      {c.net > 0n ? (
                        <>
                          pays <Amount units={c.net} /> into the vault.
                        </>
                      ) : c.net < 0n ? (
                        <>
                          receives <Amount units={-c.net} /> from the vault.
                        </>
                      ) : (
                        <>moves no money.</>
                      )}{' '}
                      Payables <Amount units={c.payableBefore} code={false} /> → <Amount units={c.payableAfter} code={false} />, receivables{' '}
                      <Amount units={c.receivableBefore} code={false} /> → <Amount units={c.receivableAfter} code={false} />.
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Notice tone="error">The solver could not produce a result for these inputs.</Notice>
            )}
          </Card>

          <Card title="Compare">
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Cleared amount when one wallet’s budget changes</caption>
                <thead>
                  <tr>
                    <th>Wallet</th>
                    <th className="num">Budget</th>
                    <th className="num">Cleared</th>
                    <th className="num">Cash used</th>
                  </tr>
                </thead>
                <tbody>
                  {compare.map((r, k) => (
                    <tr key={k}>
                      <td>{name(r.m)}</td>
                      <td className="num">
                        <Amount units={r.lv} code={false} />
                      </td>
                      <td className="num">
                        <Amount units={r.G} code={false} />
                      </td>
                      <td className="num">
                        <Amount units={r.L} code={false} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {live && (
            <Card title="Propose">
              <label className="inline-field">
                Approval window
                <select className="input input--sm" value={windowS} onChange={(e) => setWindowS(Number(e.target.value))}>
                  {WINDOWS.map((o) => (
                    <option key={o.s} value={o.s}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="form-actions">
                <WriteButton purpose="propose a plan" disabled={!canPropose} onClick={propose}>
                  Propose this plan
                </WriteButton>
                {!canPropose && w.canSign && (
                  <span className="field-hint">
                    {!members.includes(w.address ?? '')
                      ? 'Only a wallet in this group can propose.'
                      : !result || result.cleared === 0n
                        ? 'Nothing to clear (G = 0): no plan is proposed.'
                        : 'Group is larger than the MVP limits; choose a smaller subgroup.'}
                  </span>
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {live && split.excluded.length > 0 && (
        <Card title={`Left out (${leftOut.length})`}>
          {leftOut.length === 0 ? (
            <p className="muted">No open invoice is left out.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Invoices excluded from the solver and why</caption>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Debtor → Creditor</th>
                    <th className="num">Remaining</th>
                    <th>Status</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {leftOut.map(({ invoice: i, reason }) => (
                    <tr key={i.id}>
                      <td className="mono">{label(i)}</td>
                      <td>
                        <Short value={i.debtor} copy={false} /> → <Short value={i.creditor} copy={false} />
                      </td>
                      <td className="num">
                        <Amount units={i.remaining} code={false} />
                      </td>
                      <td>
                        <StatusBadge status={i.status} />
                      </td>
                      <td>{reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted">
            Paid, voided and rejected invoices are hidden. Full-only invoices can be planned only for their entire remaining amount and are not fed to the
            reference solver.
          </p>
        </Card>
      )}
    </>
  )
}
