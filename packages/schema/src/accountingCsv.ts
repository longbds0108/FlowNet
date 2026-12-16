/**
 * Accounting exports (AR and AP aging detail) turned into the same validated rows as
 * the generic CSV. Nothing is sent: the caller gets accepted rows and per-row errors.
 *
 * The column names below come from public third-party guides, not from a real export
 * of QuickBooks or Xero. They are aliases, matched case- and punctuation-insensitively.
 * Every preset is UNVERIFIED until someone checks it with a real export (TODO (human)).
 * Customers and vendors are not wallets, so the caller maps each name to a public
 * address; a name without a mapping is a row error, never a guess.
 */
import { AmountError, parseAmount } from './amount.ts'
import { normalizeReference } from './hashing.ts'
import { finishPreview, MAX_INVOICE_UNITS, type CsvError, type CsvPreview, type CsvRow } from './csv.ts'

export type PresetId = 'quickbooks_ar' | 'quickbooks_ap' | 'xero_ar' | 'xero_ap'

export interface Preset {
  id: PresetId
  label: string
  /** receivable: the party owes us. payable: we owe the party. */
  direction: 'receivable' | 'payable'
  /** Header aliases per field. Matched after lower-casing and removing non-letters and digits. */
  aliases: { reference: string[]; party: string[]; amount: string[]; dueAt: string[] }
  source: string
  verified: false
}

export const PRESETS: Record<PresetId, Preset> = {
  quickbooks_ar: {
    id: 'quickbooks_ar',
    label: 'QuickBooks · A/R aging detail (unverified)',
    direction: 'receivable',
    aliases: { reference: ['Num', 'Invoice Number', 'Invoice No'], party: ['Name', 'Customer'], amount: ['Open Balance', 'Balance Due'], dueAt: ['Due Date'] },
    source: 'Layout from public third-party guides to the A/R Aging Detail report; not checked against a real export.',
    verified: false,
  },
  quickbooks_ap: {
    id: 'quickbooks_ap',
    label: 'QuickBooks · A/P aging detail (unverified)',
    direction: 'payable',
    aliases: { reference: ['Num', 'Bill Number', 'Ref No'], party: ['Name', 'Vendor'], amount: ['Open Balance', 'Balance Due'], dueAt: ['Due Date'] },
    source: 'Layout from public third-party guides to the A/P Aging Detail report; not checked against a real export.',
    verified: false,
  },
  xero_ar: {
    id: 'xero_ar',
    label: 'Xero · Aged receivables detail (unverified)',
    direction: 'receivable',
    aliases: {
      reference: ['Number', 'Invoice Number', 'Reference'],
      party: ['Contact', 'Contact Name'],
      amount: ['Amount Due', 'Outstanding', 'Amount Outstanding'],
      dueAt: ['Due Date', 'DueDate'],
    },
    source: 'Layout from public third-party guides to the Aged Receivables Detail report; not checked against a real export.',
    verified: false,
  },
  xero_ap: {
    id: 'xero_ap',
    label: 'Xero · Aged payables detail (unverified)',
    direction: 'payable',
    aliases: {
      reference: ['Number', 'Bill Number', 'Reference'],
      party: ['Contact', 'Contact Name'],
      amount: ['Amount Due', 'Outstanding', 'Amount Outstanding'],
      dueAt: ['Due Date', 'DueDate'],
    },
    source: 'Layout from public third-party guides to the Aged Payables Detail report; not checked against a real export.',
    verified: false,
  },
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * RFC 4180 records: quoted cells may hold commas, line breaks and doubled quotes.
 * Returns the cells of each non-empty record, with the 1-based line where it starts.
 */
export function parseCsvRecords(text: string): { line: number; cells: string[]; raw: string }[] {
  const out: { line: number; cells: string[]; raw: string }[] = []
  const src = text.replace(/^﻿/, '')
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let start = 1
  let rawStart = 0
  let i = 0
  const pushRecord = (endAt: number) => {
    cells.push(cell)
    cell = ''
    if (cells.some((c) => c.trim() !== '')) out.push({ line: start, cells, raw: src.slice(rawStart, endAt).replace(/\r?\n$/, '') })
    cells = []
  }
  while (i <= src.length) {
    const ch = src[i]
    if (i === src.length) {
      if (cell !== '' || cells.length > 0 || quoted) pushRecord(i)
      break
    }
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i += 2
        continue
      }
      if (ch === '"') quoted = false
      else {
        if (ch === '\n') line++
        cell += ch
      }
      i++
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === ',') {
      cells.push(cell)
      cell = ''
    } else if (ch === '\r' && src[i + 1] === '\n') {
      pushRecord(i)
      i++
      line++
      start = line
      rawStart = i + 1
    } else if (ch === '\n') {
      pushRecord(i)
      line++
      start = line
      rawStart = i + 1
    } else cell += ch
    i++
  }
  return out
}

export interface ColumnMap {
  found: Partial<Record<'reference' | 'party' | 'amount' | 'dueAt', number>>
  missing: ('reference' | 'party' | 'amount' | 'dueAt')[]
  /** Header cells as read, for showing the user what was matched. */
  headers: string[]
}

export function detectColumns(headers: string[], preset: Preset): ColumnMap {
  const normalized = headers.map(norm)
  const found: ColumnMap['found'] = {}
  const missing: ColumnMap['missing'] = []
  for (const field of ['reference', 'party', 'amount', 'dueAt'] as const) {
    const idx = preset.aliases[field]
      .map(norm)
      .map((a) => normalized.indexOf(a))
      .find((k) => k >= 0)
    if (idx === undefined) missing.push(field)
    else found[field] = idx
  }
  return { found, missing, headers }
}

export interface AccountingPreview {
  preset: PresetId
  columns: ColumnMap
  accepted: CsvRow[]
  errors: CsvError[]
  /** Rows left out on purpose: zero balances and "Total" lines. Not errors. */
  skipped: number
  /** Wallets for names in the file that the caller did not map. Listed once each. */
  unmapped: string[]
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** UTC midnight in seconds for a real calendar date (2026-02-31 is rejected), else null. */
export function parseIsoDate(raw: string): bigint | null {
  const m = ISO_DATE.exec(raw)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const ms = Date.UTC(y, mo - 1, d)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return BigInt(ms / 1000)
}

/**
 * Preview an accounting export. `ownWallet` is our wallet (the creditor for receivables,
 * the debtor for payables). `partyWallets` maps a customer or vendor name, as written in the
 * file, to its public Stellar address. Due dates must be ISO (YYYY-MM-DD) and are read as
 * UTC midnight. Amounts may carry thousands separators. partial_ok is false for every row.
 */
export function previewAccounting(
  text: string,
  opts: { preset: PresetId; ownWallet: string; partyWallets: Readonly<Record<string, string>>; asset: string },
): AccountingPreview {
  const preset = PRESETS[opts.preset]
  const records = parseCsvRecords(text)
  const errors: CsvError[] = []
  const accepted: CsvRow[] = []
  const unmapped = new Set<string>()
  let skipped = 0
  const header = records[0]
  if (!header) {
    return {
      preset: preset.id,
      columns: { found: {}, missing: ['reference', 'party', 'amount', 'dueAt'], headers: [] },
      accepted,
      errors,
      skipped,
      unmapped: [],
    }
  }
  const columns = detectColumns(header.cells, preset)
  if (columns.missing.length) {
    errors.push({
      line: header.line,
      field: 'header',
      message: `missing column(s) for ${columns.missing.join(', ')}; expected one of ${columns.missing.map((f) => preset.aliases[f].join(' / ')).join('; ')}`,
      raw: header.raw,
    })
    return { preset: preset.id, columns, accepted, errors, skipped, unmapped: [] }
  }
  const cell = (cells: string[], field: keyof ColumnMap['found']) => (cells[columns.found[field]!] ?? '').trim()
  const seen = new Map<string, number>()
  for (const rec of records.slice(1)) {
    const party = cell(rec.cells, 'party')
    const refRaw = cell(rec.cells, 'reference')
    const amountRaw = cell(rec.cells, 'amount')
    const dueRaw = cell(rec.cells, 'dueAt')
    // A total line has its label in the first or party column and no invoice number.
    // A customer such as "Total Foods" with an invoice number is still an invoice.
    const first = (rec.cells[0] ?? '').trim()
    if (refRaw === '' && (/^total\b/i.test(first) || /^total\b/i.test(party))) {
      skipped++
      continue
    }
    const err = (field: string, message: string) => errors.push({ line: rec.line, field, message, raw: rec.raw })
    let ok = true
    let amount = 0n
    try {
      amount = parseAmount(amountRaw.replace(/,/g, ''))
    } catch (e) {
      err('amount', e instanceof AmountError ? e.message : `amount "${amountRaw}" is not a number`)
      ok = false
    }
    if (ok && amount === 0n) {
      skipped++
      continue
    }
    if (ok && amount < 0n) (err('amount', 'amount must not be negative: this is a credit, not an open invoice'), (ok = false))
    if (ok && amount > MAX_INVOICE_UNITS) (err('amount', 'amount exceeds the per-invoice cap'), (ok = false))
    let reference = ''
    try {
      reference = normalizeReference(refRaw)
    } catch (e) {
      err('reference', (e as Error).message)
      ok = false
    }
    if (!party) (err('party', 'customer or vendor name is empty'), (ok = false))
    const wallet = party && Object.hasOwn(opts.partyWallets, party) ? opts.partyWallets[party] : undefined
    if (party && !wallet) {
      unmapped.add(party)
      err('party', `"${party}" has no wallet in the mapping`)
      ok = false
    }
    const dueAt = parseIsoDate(dueRaw)
    if (dueAt === null) (err('due_at', `due date "${dueRaw}" must be a real date in YYYY-MM-DD`), (ok = false))
    if (!ok || !wallet || dueAt === null) continue
    const debtor = preset.direction === 'receivable' ? wallet : opts.ownWallet
    const creditor = preset.direction === 'receivable' ? opts.ownWallet : wallet
    if (debtor === creditor) {
      err('party', 'the customer or vendor must be a different wallet from ours')
      continue
    }
    const key = `${creditor}|${debtor}|${reference}`
    if (seen.has(key)) {
      err('reference', `reference ${reference} is already on line ${seen.get(key)}`)
      continue
    }
    seen.set(key, rec.line)
    accepted.push({ line: rec.line, reference, debtor, creditor, amount, asset: opts.asset, dueAt, partialOk: false })
  }
  return { preset: preset.id, columns, accepted, errors, skipped, unmapped: [...unmapped].sort() }
}

/** The same preview shape the generic import uses, so the import queue does not change. */
export function toCsvPreview(p: AccountingPreview): CsvPreview {
  return finishPreview(p.accepted, [], p.errors)
}

/** The name-to-wallet step: names found in the file, to be mapped to public addresses. */
export function previewAccountingWithNames(text: string, opts: { preset: PresetId; ownWallet: string; asset: string }): AccountingPreview {
  const first = previewAccounting(text, { ...opts, partyWallets: {} })
  const names = Object.fromEntries(first.unmapped.map((n) => [n, n]))
  return previewAccounting(text, { ...opts, partyWallets: names })
}
