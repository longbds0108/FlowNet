import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { errorCsv, previewCsv, solve, type Row } from './index.ts'

const root = new URL('../../../', import.meta.url).pathname

test('bigint solver reproduces demo-results.jsonl exactly', () => {
  const cases = JSON.parse(readFileSync(root + 'tools/reference/demo.json', 'utf8'))
  const results = readFileSync(root + 'tools/reference/demo-results.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  for (const c of cases) {
    const want = results.find((r) => r.case === c.id)
    const rows: Row[] = c.invoices.map(([a, b, m]: [string, string, number]) => [a, b, BigInt(m)])
    const funds = Object.fromEntries(Object.entries(c.funds).map(([k, v]) => [k, BigInt(v as number)]))
    const got = solve(rows, funds)
    assert.deepEqual(got.applied.map(Number), want.applied, c.id)
    assert.equal(Number(got.cleared), want.cleared)
    assert.equal(Number(got.netFunding), want.net_funding)
  }
})

test('bigint solver matches the Python worker vector-for-vector on random graphs (10^-7 units)', () => {
  let seed = 20261215
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed / 2 ** 31)
  const W = ['A', 'B', 'C', 'D']
  const batch: { invoices: [string, string, string][]; funds: Record<string, string> }[] = []
  for (let k = 0; k < 60; k++) {
    const n = 1 + Math.floor(rnd() * 5)
    const inv: [string, string, string][] = []
    for (let i = 0; i < n; i++) {
      const a = W[Math.floor(rnd() * 4)]
      let b = W[Math.floor(rnd() * 4)]
      if (a === b) b = W[(W.indexOf(a) + 1) % 4]
      inv.push([a, b, String(BigInt(1 + Math.floor(rnd() * 30)) * 3_333_333n)])
    }
    batch.push({ invoices: inv, funds: Object.fromEntries(W.map((w) => [w, String(BigInt(Math.floor(rnd() * 40)) * 2_500_001n)])) })
  }
  const py = `import json,sys\nsys.path.insert(0,${JSON.stringify(root)})\nfrom solver import solve\nfor c in json.load(sys.stdin):\n  r=solve([(a,b,int(m)) for a,b,m in c['invoices']],{k:int(v) for k,v in c['funds'].items()})\n  print(json.dumps([str(x) for x in r['applied']]))`
  const out = execFileSync('python3', ['-c', py], { input: JSON.stringify(batch), encoding: 'utf8' })
    .trim()
    .split('\n')
  batch.forEach((c, i) => {
    const got = solve(
      c.invoices.map(([a, b, m]) => [a, b, BigInt(m)] as Row),
      Object.fromEntries(Object.entries(c.funds).map(([k, v]) => [k, BigInt(v)])),
    )
    assert.deepEqual(got.applied.map(String), JSON.parse(out[i]), `case ${i}`)
  })
})

test('F02: spec CSV sample previews cleanly', () => {
  const csv = `reference,debtor,creditor,amount,asset,due_at,partial_ok
INV-001,A,B,10.0000000,FUSD,2026-12-14T00:00:00Z,true
INV-002,B,C,8.0000000,FUSD,2026-12-14T00:00:00Z,true
INV-003,C,A,7.0000000,FUSD,2026-12-14T00:00:00Z,true
`
  const p = previewCsv(csv, { asset: 'FUSD' })
  assert.equal(p.errors.length, 0)
  assert.equal(p.accepted.length, 3)
  assert.equal(p.accepted[0].amount, 100_000_000n)
  assert.equal(p.accepted[0].dueAt, 1797206400n)
  assert.match(p.digest, /^[0-9a-f]{64}$/)
})

test('F02/T04: CSV errors are reported per line and field', () => {
  const csv = `reference,debtor,creditor,amount,asset,due_at,partial_ok
INV-001,A,B,1e3,FUSD,2026-12-14T00:00:00Z,true
INV-002,B,B,8,FUSD,2026-12-14T00:00:00Z,true
INV-003,C,A,-7,FUSD,2026-12-14T00:00:00Z,true
INV-004,C,A,"1,000",FUSD,2026-12-14T00:00:00Z,true
INV-005,C,A,1.00000001,FUSD,2026-12-14,true
INV-006,C,A,0,EURC,2026-12-14T00:00:00Z,maybe
inv-007,C,A,1000000.0000001,FUSD,2026-12-14T00:00:00Z,true
INV-008,C,A,1,FUSD,2026-12-14T00:00:00Z,false
inv-008 ,C,A,2,FUSD,2026-12-14T00:00:00Z,false
`
  const p = previewCsv(csv, { asset: 'FUSD' })
  const at = (line: number) => p.errors.filter((e) => e.line === line).map((e) => e.field)
  assert.deepEqual(at(2), ['amount'])
  assert.deepEqual(at(3), ['creditor'])
  assert.deepEqual(at(4), ['amount'])
  assert.deepEqual(at(5), ['row'])
  assert.deepEqual(at(6), ['amount', 'due_at'])
  assert.deepEqual(at(7), ['amount', 'asset', 'partial_ok'])
  assert.deepEqual(at(8), ['amount'])
  assert.equal(p.accepted.length, 1)
  assert.deepEqual(p.duplicates, [{ line: 10, firstLine: 9, key: 'A|C|INV-008' }])
  assert.match(errorCsv(p), /^line,field,message,raw\n2,amount/)
})

test('row limit is enforced', () => {
  const rows = Array.from({ length: 4 }, (_, i) => `R-${i},A,B,1,FUSD,2026-12-14T00:00:00Z,true`)
  const p = previewCsv(['reference,debtor,creditor,amount,asset,due_at,partial_ok', ...rows].join('\n'), { asset: 'FUSD', maxRows: 3 })
  assert.equal(p.accepted.length, 3)
  assert.equal(p.errors[0].field, 'rows')
})
