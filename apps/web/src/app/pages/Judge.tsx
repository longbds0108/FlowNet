import { useState, type ReactNode } from 'react'

import STATUS from '../../../../../docs/status.json'
import { checkPlan, checkTx, type Row } from '../checks'
import { DEPLOYMENT, explorerContract, explorerTx } from '../config'
import { FaucetButton } from '../Faucet'
import { Link } from '../router'
import { useChain } from '../state'
import { Card, Notice, PageHead } from '../ui'

const STATE_LABEL: Record<string, string> = {
  DONE: 'Done',
  PARTIAL: 'Partly done',
  NOT_RUN: 'Not run',
  TODO_HUMAN: 'TODO (human)',
}

const STATE_TONE: Record<string, string> = {
  DONE: 'ok',
  PARTIAL: 'warn',
  NOT_RUN: 'muted',
  TODO_HUMAN: 'muted',
}

const CLONE = ['git clone https://github.com/longbds0108/FlowNet.git', 'cd FlowNet', 'npm ci && npm run dev'].join('\n')
const CHECKS = [
  'npm test',
  'npm run lint && npm run typecheck',
  'npm run build && npm run check:branding',
  'npm run verify:offline',
  'cargo test',
  'python3 test_solver.py',
  'npm run e2e',
].join('\n')

/** Runs one real check on click and shows its rows. */
function VerifyNow({ label, run }: { label: string; run: () => Promise<Row[]> }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      setRows(await run())
    } catch (e) {
      setRows([
        { id: 'rpc', status: 'MISSING', detail: `Testnet could not be read right now (${e instanceof Error ? e.message : String(e)}). Try again in a moment.` },
      ])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="judge-verify">
      <button className="btn btn--ghost btn--sm" onClick={go} disabled={busy} aria-label={`Verify now: ${label}`}>
        {busy ? 'Checking…' : 'Verify now'}
      </button>
      {rows && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Result</th>
                <th>Check</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.id}-${i}`}>
                  <td>
                    <span
                      className={`status status--${r.status === 'PASS' ? 'ok' : r.status === 'FAIL' ? 'error' : r.status === 'MISSING' ? 'warn' : 'muted'}`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="mono">{r.id}</td>
                  <td>{r.detail as ReactNode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function Judge() {
  const chain = useChain()
  const plan = DEPLOYMENT.canonical_plan_hash
  const settle = DEPLOYMENT.canonical_settle_tx
  const bundle = `/evidence/${DEPLOYMENT.canonical_bundle}/`
  const video = DEPLOYMENT.demo_video_url.trim()
  const live = DEPLOYMENT.live_url.trim()

  return (
    <>
      <PageHead
        title="For judges"
        lead="Everything needed to check this project in a few minutes. The checks run in your browser against Stellar Testnet, and every claim below points to something you can open or run."
      />
      <Notice tone="warn">Testnet prototype. It has not been audited, it uses no real money, and amounts are in FUSD, a simulated test asset.</Notice>

      <Card title="Test funds for your wallet">
        <p className="muted">
          A round needs Testnet XLM for fees and some FUSD. The faucet asks Friendbot for XLM when the account is new and sends up to 50 FUSD once your wallet
          has a FUSD trustline. Your wallet signs the trustline; the site never holds your key.
        </p>
        <FaucetButton />
      </Card>

      <Card title="Live deployment">
        <dl className="stats judge-facts">
          {live && (
            <div>
              <dt>Live app</dt>
              <dd>
                <a href={live}>{live}</a>
              </dd>
            </div>
          )}
          <div>
            <dt>Network</dt>
            <dd>Stellar Testnet · {DEPLOYMENT.network_passphrase}</dd>
          </div>
          <div>
            <dt>FlowNet contract</dt>
            <dd>
              <a href={explorerContract(DEPLOYMENT.flownet_contract_id)} rel="noreferrer">
                <span className="mono">{DEPLOYMENT.flownet_contract_id}</span>
              </a>
            </dd>
          </div>
          <div>
            <dt>Deploy transaction</dt>
            <dd>
              <a href={explorerTx(DEPLOYMENT.deploy_tx)} rel="noreferrer">
                <span className="mono">{DEPLOYMENT.deploy_tx}</span>
              </a>
            </dd>
          </div>
          <div>
            <dt>WASM SHA-256</dt>
            <dd className="mono">{DEPLOYMENT.wasm_sha256}</dd>
          </div>
          <div>
            <dt>Token</dt>
            <dd>FUSD, simulated test asset</dd>
          </div>
        </dl>
      </Card>

      <Card title="Canonical settlement">
        <p className="muted">Three companies owe 10, 8 and 7 (25 in total). A funds 1. The plan clears 23, pays C 1 net and leaves A owing B 2.</p>
        <dl className="stats judge-facts">
          <div>
            <dt>Plan hash</dt>
            <dd className="mono">{plan}</dd>
            <dd>
              <VerifyNow label="plan hash" run={async () => (await checkPlan(plan)).rows} />
            </dd>
          </div>
          <div>
            <dt>Settle transaction</dt>
            <dd>
              <a href={explorerTx(settle)} rel="noreferrer">
                <span className="mono">{settle}</span>
              </a>
            </dd>
            <dd>
              <VerifyNow label="settle transaction" run={() => checkTx(settle, chain.data?.events ?? [])} />
            </dd>
          </div>
          <div>
            <dt>Evidence bundle</dt>
            <dd>
              <Link to={`/verify?bundle=${encodeURIComponent(bundle)}`}>Verify this bundle in the browser</Link>
            </dd>
          </div>
        </dl>
        <p className="muted">
          To check the same bundle from a terminal, with no network:{' '}
          <span className="mono">npm run verify -- evidence/{DEPLOYMENT.canonical_bundle} --offline</span>
        </p>
      </Card>

      {video && (
        <Card title="Demo video">
          <p>
            <a href={video} rel="noreferrer">
              {video}
            </a>
          </p>
        </Card>
      )}

      <Card title="Status">
        {STATUS.areas.map((area) => (
          <section key={area.area} className="judge-area">
            <h3>{area.area}</h3>
            <ul className="row-list">
              {area.items.map((it) => (
                <li key={it.id}>
                  <span className={`status status--${STATE_TONE[it.state] ?? 'muted'}`}>{STATE_LABEL[it.state] ?? it.state}</span> <span>{it.item}</span>{' '}
                  <span className="muted">· {it.evidence}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="muted">Updated {STATUS.updated}. Source: docs/status.json, the same file the README status section is generated from.</p>
      </Card>

      <Card title="Run it yourself">
        <p>Requires Node 22.18 or newer. The app needs no backend and no wallet to start.</p>
        <pre className="code">{CLONE}</pre>
        <p>Checks:</p>
        <pre className="code">{CHECKS}</pre>
      </Card>
    </>
  )
}
