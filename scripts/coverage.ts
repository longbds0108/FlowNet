/**
 * Line coverage for the tool packages, from Node's built-in test coverage (no extra
 * dependency). Writes docs/coverage.json with the numbers from this run. Target: 85%
 * line coverage for schema, verifier and mcp. This script reports the gap; it does not
 * fail the build, so a number below target is shown, not hidden.
 *
 *   node scripts/coverage.ts
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { ROOT } from './lib/env.ts'

const TARGET = 85

const PACKAGES: { name: string; dir: string; files: string[] }[] = [
  { name: 'schema', dir: 'packages/schema', files: testFiles('packages/schema') },
  { name: 'verifier', dir: 'packages/verifier', files: testFiles('packages/verifier') },
  { name: 'mcp', dir: 'packages/mcp', files: testFiles('packages/mcp') },
]

/** Test files from the package's own test script, so coverage runs exactly the suite CI runs. */
function testFiles(dir: string): string[] {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8')) as { scripts: { test: string } }
  return pkg.scripts.test
    .replace(/^node --test /, '')
    .split(/\s+/)
    .filter((f) => f.endsWith('.ts'))
}

interface Result {
  name: string
  line: number
  branch: number
  functions: number
  target: number
  meets_target: boolean
}

const results: Result[] = []
for (const p of PACKAGES) {
  const out = execFileSync(process.execPath, ['--test', '--experimental-test-coverage', ...p.files], {
    cwd: path.join(ROOT, p.dir),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
  const m = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(out)
  if (!m) throw new Error(`no coverage summary for ${p.name}`)
  const line = Number(m[1])
  results.push({ name: p.name, line, branch: Number(m[2]), functions: Number(m[3]), target: TARGET, meets_target: line >= TARGET })
}

writeFileSync(
  path.join(ROOT, 'docs/coverage.json'),
  JSON.stringify(
    {
      generated_utc: new Date().toISOString(),
      measure: 'node --test --experimental-test-coverage, line / branch / function %',
      target_line_percent: TARGET,
      packages: results,
    },
    null,
    2,
  ) + '\n',
)
// README badge, between markers, generated from the numbers above (never typed by hand).
const readmePath = path.join(ROOT, 'README.md')
const readme = readFileSync(readmePath, 'utf8')
const label = results.map((r) => `${r.name} ${r.line.toFixed(1)}%`).join(' · ')
const color = results.every((r) => r.meets_target) ? 'brightgreen' : 'orange'
const badge = `[![Coverage](https://img.shields.io/badge/${encodeURIComponent('coverage ' + label)}-${color})](docs/coverage.json)`
const begin = '<!-- coverage:begin -->'
const end = '<!-- coverage:end -->'
const re = new RegExp(`${begin}[\\s\\S]*?${end}`)
if (re.test(readme)) writeFileSync(readmePath, readme.replace(re, `${begin}${badge}${end}`))

for (const r of results)
  console.log(
    `${r.name.padEnd(9)} line ${r.line.toFixed(2).padStart(6)}%  branch ${r.branch.toFixed(2).padStart(6)}%  functions ${r.functions.toFixed(2).padStart(6)}%  ${r.meets_target ? 'meets 85%' : 'BELOW 85%'}`,
  )
