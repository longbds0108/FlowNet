/**
 * Copies every evidence bundle into apps/web/public/evidence and writes
 * apps/web/public/data/evidence-index.json, which the web /evidence page reads.
 * The index lives outside evidence/ because Vercel serves evidence/index.json for
 * the /evidence route and the app page would never load. Each bundle is verified first with
 * the independent verifier (online unless --offline); the verdict is stored
 * next to the copy as verification.json. Source bundles are never modified.
 *
 *   node scripts/publish-evidence.ts [--offline]
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { toJson } from '@flownet/schema'
import { verify } from '../packages/verifier/src/cli.ts'

import { ROOT } from './lib/env.ts'

const offline = process.argv.includes('--offline')
const SRC = path.join(ROOT, 'evidence')
const OUT = path.join(ROOT, 'apps/web/public/evidence')
const DATA = path.join(ROOT, 'apps/web/public/data')

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const index: unknown[] = []
for (const epoch of readdirSync(SRC).sort()) {
  const epochDir = path.join(SRC, epoch)
  if (!statSync(epochDir).isDirectory()) continue
  for (const run of readdirSync(epochDir).sort()) {
    const dir = path.join(epochDir, run)
    if (!existsSync(path.join(dir, 'manifest.json'))) continue
    const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    if (manifest.share !== 'public') {
      console.log(`skip ${run}: share=${manifest.share}`)
      continue
    }
    const files = readdirSync(dir).sort()
    const dest = path.join(OUT, epoch, run)
    mkdirSync(dest, { recursive: true })
    for (const f of files) copyFileSync(path.join(dir, f), path.join(dest, f))

    const v = await verify(dir, { offline })
    const checked = new Date().toISOString()
    writeFileSync(path.join(dest, 'verification.json'), toJson({ verifier: '@flownet/verifier 0.1.0', checked_at_utc: checked, mode: offline ? 'offline' : 'online', ...v }) + '\n')

    const metricsFile = path.join(dir, 'metrics.csv')
    const metrics = !existsSync(metricsFile) ? {} : Object.fromEntries(
      readFileSync(metricsFile, 'utf8')
        .trim()
        .split('\n')
        .slice(1)
        .map((l) => l.split(',')),
    )
    index.push({
      epoch,
      run_id: run,
      path: `/evidence/${epoch}/${run}/`,
      scenario: manifest.scenario,
      acceptance_cases: manifest.acceptance_cases ?? [],
      utc: manifest.utc,
      source: manifest.source ?? null,
      data_class: manifest.data_class,
      plan_hash: manifest.plan_hash ?? null,
      tx_count: (manifest.tx_hashes ?? []).length,
      tx_hashes: manifest.tx_hashes ?? [],
      files,
      metrics,
      verification: { label: v.label, exit: v.exit, flags: v.flags, plan_status: v.plan_status, checked_at_utc: checked, mode: offline ? 'offline' : 'online' },
    })
    console.log(`${v.label.padEnd(17)} ${epoch}/${run}`)
  }
}

writeFileSync(path.join(ROOT, 'apps/web/public/data/evidence-index.json'), toJson({ generated_at_utc: new Date().toISOString(), bundles: index }) + '\n')

// Local (non-chain) reference data shown on /benchmark.
mkdirSync(DATA, { recursive: true })
for (const f of ['comparison.csv', 'demo-results.jsonl', 'tests.log']) {
  if (existsSync(path.join(ROOT, f))) copyFileSync(path.join(ROOT, f), path.join(DATA, f))
}
console.log(`wrote ${index.length} bundle(s) to ${path.relative(ROOT, OUT)}`)
