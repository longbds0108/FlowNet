/**
 * CSV import preview (spec §9.1). Validates every row, never sends anything.
 *   reference,debtor,creditor,amount,asset,due_at,partial_ok
 */
import { AmountError, formatAmount, parseAmount, UNIT } from './amount.ts'
import { normalizeReference, sha256, toHex } from './hashing.ts'

export const CSV_HEADER = ['reference', 'debtor', 'creditor', 'amount', 'asset', 'due_at', 'partial_ok'] as const
export const MAX_ROWS = 1000
export const MAX_INVOICE_UNITS = 1_000_000n * UNIT

export interface CsvRow {
  line: number
  reference: string
  debtor: string
  creditor: string
  amount: bigint
  asset: string
  dueAt: bigint
  partialOk: boolean
}

export interface CsvError {
  line: number
  field: string
  message: string
  raw: string
}

export interface CsvPreview {
  accepted: CsvRow[]
  duplicates: { line: number; firstLine: number; key: string }[]
  errors: CsvError[]
  /** SHA-256 of the normalised accepted rows, for both parties to compare. */
  digest: string
  normalized: string
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

export function previewCsv(text: string, opts: { asset: string; maxRows?: number } = { asset: 'FUSD' }): CsvPreview {
  const errors: CsvError[] = []
  const accepted: CsvRow[] = []
  const duplicates: CsvPreview['duplicates'] = []
  const clean = text.replace(/^﻿/, '')
  const lines = clean.split(/\r?\n/)
  const header = (lines[0] ?? '').trim()
  if (header !== CSV_HEADER.join(',')) {
    errors.push({ line: 1, field: 'header', message: `header must be exactly: ${CSV_HEADER.join(',')}`, raw: header })
    return { accepted, duplicates, errors, digest: '', normalized: '' }
  }
  const body = lines
    .slice(1)
    .map((raw, i) => ({ raw, line: i + 2 }))
    .filter((r) => r.raw.trim() !== '')
  const max = opts.maxRows ?? MAX_ROWS
  if (body.length > max) {
    errors.push({ line: body[max].line, field: 'rows', message: `at most ${max} rows per file`, raw: '' })
  }
  const seen = new Map<string, number>()
  for (const { raw, line } of body.slice(0, max)) {
    const cells = raw.split(',')
    const err = (field: string, message: string) => errors.push({ line, field, message, raw })
    if (cells.length !== CSV_HEADER.length) {
      err('row', `expected ${CSV_HEADER.length} columns, got ${cells.length}`)
      continue
    }
    const [refRaw, debtor, creditor, amountRaw, asset, dueRaw, partialRaw] = cells.map((c) => c.trim())
    let ok = true
    let reference = ''
    try {
      reference = normalizeReference(refRaw)
    } catch (e) {
      err('reference', (e as Error).message)
      ok = false
    }
    if (!debtor) (err('debtor', 'debtor is empty'), (ok = false))
    if (!creditor) (err('creditor', 'creditor is empty'), (ok = false))
    if (debtor && debtor === creditor) (err('creditor', 'debtor and creditor must be different wallets'), (ok = false))
    let amount = 0n
    try {
      amount = parseAmount(amountRaw)
      if (amount <= 0n) (err('amount', 'amount must be greater than 0'), (ok = false))
      else if (amount > MAX_INVOICE_UNITS) (err('amount', `amount exceeds the ${formatAmount(MAX_INVOICE_UNITS)} cap`), (ok = false))
    } catch (e) {
      err('amount', e instanceof AmountError ? e.message : String(e))
      ok = false
    }
    if (asset !== opts.asset) (err('asset', `asset must be ${opts.asset} (one asset per group)`), (ok = false))
    let dueAt = 0n
    if (!ISO_UTC.test(dueRaw) || Number.isNaN(Date.parse(dueRaw))) (err('due_at', 'due_at must be UTC like 2026-12-14T00:00:00Z'), (ok = false))
    else dueAt = BigInt(Date.parse(dueRaw) / 1000)
    if (partialRaw !== 'true' && partialRaw !== 'false') (err('partial_ok', 'partial_ok must be true or false'), (ok = false))
    if (!ok) continue
    const key = `${creditor}|${debtor}|${reference}`
    if (seen.has(key)) {
      duplicates.push({ line, firstLine: seen.get(key)!, key })
      continue
    }
    seen.set(key, line)
    accepted.push({ line, reference, debtor, creditor, amount, asset, dueAt, partialOk: partialRaw === 'true' })
  }
  return finishPreview(accepted, duplicates, errors)
}

/** Shared by the generic and accounting previews: the normalised rows and their digest. */
export function finishPreview(accepted: CsvRow[], duplicates: CsvPreview['duplicates'], errors: CsvError[]): CsvPreview {
  const normalized = accepted
    .map((r) =>
      [
        r.reference,
        r.debtor,
        r.creditor,
        formatAmount(r.amount),
        r.asset,
        new Date(Number(r.dueAt) * 1000).toISOString().replace('.000', ''),
        String(r.partialOk),
      ].join(','),
    )
    .join('\n')
  return { accepted, duplicates, errors, digest: accepted.length ? toHex(sha256(normalized)) : '', normalized }
}

/** Rows with errors plus an error column, for download. */
export function errorCsv(p: CsvPreview): string {
  return ['line,field,message,raw', ...p.errors.map((e) => [e.line, e.field, JSON.stringify(e.message), JSON.stringify(e.raw)].join(','))].join('\n') + '\n'
}
