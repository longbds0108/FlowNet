/**
 * Scripted case T06, read-only. Wrong network, wrong issuer, missing account
 * and missing trustline must each be blocked before a transaction is built.
 * Nothing is signed or sent. The result is written to
 * evidence/scenarios/t06-<utc>.json with "sent": false for every case.
 *
 *   node scripts/t06.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { assertCanSend, evaluatePreflight, fetchJson, preflight, trustlineProblems, type TrustlineFacts } from '@flownet/schema'
import { Keypair } from '@stellar/stellar-sdk'

import { chainConfig, loadDeployment, ROOT } from './lib/env.ts'

type Balances = { balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string; is_authorized?: boolean }[] }

async function facts(horizon: string, account: string, code: string, issuer: string): Promise<TrustlineFacts> {
  const { status, body } = await fetchJson<Balances>(`${horizon}/accounts/${account}`)
  if (status === 404 || !body) return { exists: false, trustline: null }
  const tl = body.balances.find((b) => b.asset_code === code && b.asset_issuer === issuer)
  return { exists: true, trustline: tl ? { balance: tl.balance, limit: '0', authorized: tl.is_authorized !== false } : null }
}

const d = loadDeployment()
const cfg = chainConfig(d)
const asset = { code: d.asset.code, issuer: d.asset.issuer }
const results: { case: string; problems: string[]; blocked: boolean; sent: false }[] = []
const record = (name: string, problems: string[]) => {
  let blocked = false
  try {
    assertCanSend(problems)
  } catch {
    blocked = true
  }
  results.push({ case: name, problems, blocked, sent: false })
  console.log(`${blocked ? 'BLOCKED' : 'allowed'}  ${name}${problems.length ? ` — ${problems.join('; ')}` : ''}`)
}

// 1. The real Testnet preflight must pass; this is the control case.
const live = await preflight(cfg, d.protocol_version)
record('live preflight on the configured Testnet RPC', live.problems)

// 2. A wallet or RPC on Mainnet is refused.
record(
  'preflight against a Mainnet passphrase',
  evaluatePreflight(
    cfg,
    { healthStatus: 'healthy', passphrase: 'Public Global Stellar Network ; September 2015', protocolVersion: d.protocol_version },
    d.protocol_version,
  ).problems,
)

// 3. Demo wallet A has the real trustline: allowed.
const A = d.demo_wallets.A as string
record(`demo wallet A, real ${asset.code} issuer`, trustlineProblems(asset, await facts(d.horizon_url, A, asset.code, asset.issuer)))

// 4. Wrong issuer: the same code from another account has no trustline: blocked.
record(
  'demo wallet A, wrong issuer',
  trustlineProblems({ code: asset.code, issuer: d.reader_account }, await facts(d.horizon_url, A, asset.code, d.reader_account)),
)

// 5. Account that was never funded: blocked.
const fresh = Keypair.random().publicKey()
record('unfunded account', trustlineProblems(asset, await facts(d.horizon_url, fresh, asset.code, asset.issuer)))

const utc = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z')
const dir = path.join(ROOT, 'evidence', 'scenarios')
mkdirSync(dir, { recursive: true })
const file = path.join(dir, `t06-${utc}.json`)
writeFileSync(
  file,
  JSON.stringify(
    {
      scenario: 'T06',
      utc: new Date().toISOString(),
      network: d.network_passphrase,
      rpc_url: d.rpc_url,
      read_only: true,
      note: 'Read-only checks on Testnet. No transaction was built, signed or sent in this run.',
      cases: results,
    },
    null,
    2,
  ) + '\n',
)
console.log(`wrote ${path.relative(ROOT, file)}`)
// Expected: the control and the real trustline are allowed; the rest are blocked.
const expected = [false, true, false, true, true]
process.exit(results.every((r, i) => r.blocked === expected[i]) ? 0 : 1)
