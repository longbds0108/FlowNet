/** Evidence bundle writer (spec §13). Every file is synthetic, public test data. */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { toJson } from '@flownet/schema'

import { ROOT } from './env.ts'

export const DATA_CLASS = { data_class: 'synthetic', share: 'public' } as const

export class Bundle {
  readonly dir: string

  constructor(epoch: string, runId: string) {
    this.dir = path.join(ROOT, 'evidence', epoch, runId)
    mkdirSync(this.dir, { recursive: true })
  }

  json(name: string, body: Record<string, unknown>) {
    writeFileSync(path.join(this.dir, name), toJson({ ...DATA_CLASS, ...body }) + '\n')
  }

  jsonl(name: string, rows: unknown[]) {
    writeFileSync(path.join(this.dir, name), rows.map((r) => toJson(r, 0)).join('\n') + (rows.length ? '\n' : ''))
  }

  csv(name: string, header: string[], rows: (string | number | bigint)[][]) {
    const lines = [header.join(','), ...rows.map((r) => r.map(String).join(','))]
    writeFileSync(path.join(this.dir, name), lines.join('\n') + '\n')
  }

  /** SHA256SUMS over every file except itself, sorted by name. */
  seal() {
    const files = readdirSync(this.dir)
      .filter((f) => f !== 'SHA256SUMS')
      .sort()
    const lines = files.map(
      (f) =>
        `${createHash('sha256')
          .update(readFileSync(path.join(this.dir, f)))
          .digest('hex')}  ${f}`,
    )
    writeFileSync(path.join(this.dir, 'SHA256SUMS'), lines.join('\n') + '\n')
  }
}
