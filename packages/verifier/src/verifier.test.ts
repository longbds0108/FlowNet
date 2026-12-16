import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { verify } from './cli.ts'

const FIX = new URL('../fixtures/', import.meta.url).pathname

function copy(name: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fn-verify-'))
  cpSync(path.join(FIX, name), dir, { recursive: true })
  return dir
}

/** A forger who edits a file and also rewrites SHA256SUMS so checksums still pass. */
function edit(dir: string, file: string, mutate: (j: any) => void, resealSums = true) {
  const p = path.join(dir, file)
  const j = JSON.parse(readFileSync(p, 'utf8'))
  mutate(j)
  writeFileSync(p, JSON.stringify(j, null, 2) + '\n')
  if (resealSums) {
    const files = readdirSync(dir)
      .filter((f) => f !== 'SHA256SUMS' && f !== 'verification.json')
      .sort()
    writeFileSync(
      path.join(dir, 'SHA256SUMS'),
      files
        .map(
          (f) =>
            `${createHash('sha256')
              .update(readFileSync(path.join(dir, f)))
              .digest('hex')}  ${f}`,
        )
        .join('\n') + '\n',
    )
  }
}

const failed = (v: Awaited<ReturnType<typeof verify>>) => v.checks.filter((c) => c.status === 'FAIL').map((c) => c.id)

test('untouched canonical bundle verifies locally', async () => {
  const v = await verify(copy('canonical'), { offline: true })
  assert.equal(v.label, 'VERIFIED_LOCAL')
  assert.equal(v.exit, 0)
  assert.ok(v.checks.some((c) => c.id === 'optimality' && c.detail.startsWith('OPTIMAL')))
})

test('zero-funding bundle: netting only, no money moved', async () => {
  const v = await verify(copy('zero'), { offline: true })
  assert.equal(v.exit, 0)
  const moves = v.checks.find((c) => c.id === 'token.movements')!
  assert.match(moves.detail, /no wallet or contract balance moved/)
})

test('T24: edited file without resealing -> checksums', async () => {
  const dir = copy('canonical')
  edit(dir, 'plan.json', (j) => (j.lines[0].applied = '90000000'), false)
  const v = await verify(dir, { offline: true })
  assert.equal(v.exit, 1)
  assert.ok(failed(v).includes('checksums'))
})

test('T24: changed amount -> plan hash and arithmetic', async () => {
  const dir = copy('canonical')
  edit(dir, 'plan.json', (j) => (j.lines[1].applied = '90000000'))
  const v = await verify(dir, { offline: true })
  assert.equal(v.exit, 1)
  assert.ok(failed(v).includes('plan.hash'), failed(v).join(','))
})

test('T24: changed network -> network id and recomputed IDs', async () => {
  const dir = copy('canonical')
  edit(dir, 'manifest.json', (j) => (j.network_passphrase = 'Public Global Stellar Network ; September 2015'))
  const v = await verify(dir, { offline: true })
  assert.equal(v.exit, 1)
  assert.ok(failed(v).includes('manifest.network_id'))
})

test('T24: changed plan hash -> plan.hash', async () => {
  const dir = copy('canonical')
  edit(dir, 'manifest.json', (j) => (j.plan_hash = 'ff' + j.plan_hash.slice(2)))
  const v = await verify(dir, { offline: true })
  assert.ok(failed(v).includes('plan.hash'))
})

test('T24: inflated payout in receipt -> receipt totals', async () => {
  const dir = copy('canonical')
  edit(dir, 'after.json', (j) => (j.receipt.totalPaid = '20000000'))
  const v = await verify(dir, { offline: true })
  assert.deepEqual(
    failed(v).filter((f) => f.startsWith('receipt')),
    ['receipt.totals'],
  )
})

test('T24: tampered residual -> residuals', async () => {
  const dir = copy('canonical')
  edit(dir, 'after.json', (j) => (j.invoices[0].remaining = '0'))
  const v = await verify(dir, { offline: true })
  assert.ok(failed(v).includes('residuals'))
})

test('missing before/after -> PARTIAL with exit 2', async () => {
  const dir = copy('canonical')
  edit(dir, 'manifest.json', () => {})
  const { rmSync } = await import('node:fs')
  rmSync(path.join(dir, 'before.json'))
  edit(dir, 'manifest.json', () => {})
  const v = await verify(dir, { offline: true })
  assert.equal(v.label, 'PARTIAL')
  assert.equal(v.exit, 2)
})
