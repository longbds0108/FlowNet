/**
 * Runs every scenario N times on Stellar Testnet with demo wallets A–E, then
 * publishes and verifies the evidence bundles. THIS SENDS TESTNET TRANSACTIONS.
 * It is not run by CI and not run by the author of this change.
 *
 * Before the Testnet runs it runs T20 once, offline: a lost answer after a send is
 * resolved by lookup, with one send only (packages/schema/src/submit.test.ts). Each run
 * then includes T06, which is read-only: wrong network, wrong issuer, missing account and
 * missing trustline are blocked before anything is built or sent.
 *
 *   npm run testnet:all                # 3 runs of each scenario
 *   npm run testnet:all -- --runs 1    # one run of each
 *
 * Results are written from what actually happened: exit codes and timings only.
 * Nothing is filled in for a run that did not finish.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { arg, ROOT } from './lib/env.ts'

const SCENARIOS = ['t06', 'canonical', 'zero', 'full', 't27', 'cancel', 'expire'] as const

interface RunRecord {
  run: number
  scenario: string
  started_utc: string
  finished_utc: string
  exit_code: number
  ok: boolean
}

const runs = Number(arg('runs', '3'))
if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer')

const records: RunRecord[] = []

// T20 is offline: a fake RPC, no network and no transaction.
{
  const started = new Date().toISOString()
  let code = 0
  try {
    execFileSync(process.execPath, ['--test', path.join(ROOT, 'packages/schema/src/submit.test.ts')], { stdio: 'inherit', cwd: ROOT })
  } catch (e) {
    code = (e as { status?: number }).status ?? 1
  }
  records.push({ run: 0, scenario: 'T20 (offline)', started_utc: started, finished_utc: new Date().toISOString(), exit_code: code, ok: code === 0 })
  console.log(`T20 offline tests: ${code === 0 ? 'ok' : `exit ${code}`}`)
}

const commandFor = (scenario: (typeof SCENARIOS)[number]): string[] =>
  scenario === 't06' ? [path.join(ROOT, 'scripts/t06.ts')] : [path.join(ROOT, 'scripts/run-demo.ts'), scenario]

for (let r = 1; r <= runs; r++) {
  for (const scenario of SCENARIOS) {
    const started = new Date().toISOString()
    let code = 0
    try {
      execFileSync(process.execPath, commandFor(scenario), { stdio: 'inherit', cwd: ROOT })
    } catch (e) {
      code = (e as { status?: number }).status ?? 1
    }
    records.push({ run: r, scenario, started_utc: started, finished_utc: new Date().toISOString(), exit_code: code, ok: code === 0 })
    console.log(`run ${r} ${scenario}: ${code === 0 ? 'ok' : `exit ${code}`}`)
  }
}

let published = 0
try {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/publish-evidence.ts')], { stdio: 'inherit', cwd: ROOT })
  published = 1
} catch {
  published = 0
}

const utc = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z')
const dir = path.join(ROOT, 'evidence', 'scenarios')
mkdirSync(dir, { recursive: true })
const file = path.join(dir, `run-all-${utc}.json`)
writeFileSync(file, JSON.stringify({ runs_requested: runs, scenarios: SCENARIOS, publish_ok: published === 1, records }, null, 2) + '\n')
console.log(`wrote ${path.relative(ROOT, file)}`)
process.exit(records.every((r) => r.ok) && published === 1 ? 0 : 1)
