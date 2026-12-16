import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { parseCsvRecords, parseIsoDate, PRESETS, previewAccounting } from './accountingCsv.ts'
import { parseAmount } from './amount.ts'

const OWN = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
const C = 'GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF'
const D = 'GCENQPC5M5AK7YXLVJFGEFF5XGEJFRTTVHBLT533NNEYXK7WAIX7CAES'
const E = 'GAUCZDX26EFQH6RZ2LXV3DY3BK326F4LM5DLTTBARNA7UKYKWBTYXNWE'
const fixture = (name: string) => readFileSync(new URL(`../fixtures/accounting/${name}`, import.meta.url), 'utf8')

test('parseCsvRecords: quoted commas, doubled quotes, CRLF and a multi-line cell', () => {
  const recs = parseCsvRecords('a,"b, c","say ""hi"""\r\n"line one\nline two",x,y\r\n\r\nlast,row,here')
  assert.deepEqual(
    recs.map((r) => r.cells),
    [
      ['a', 'b, c', 'say "hi"'],
      ['line one\nline two', 'x', 'y'],
      ['last', 'row', 'here'],
    ],
  )
  assert.equal(recs[0].line, 1)
  assert.equal(recs[1].line, 2)
})

test('parseIsoDate: real calendar dates only', () => {
  assert.equal(parseIsoDate('2026-12-01'), BigInt(Date.UTC(2026, 11, 1)) / 1000n)
  assert.equal(parseIsoDate('2026-02-31'), null)
  assert.equal(parseIsoDate('31/12/2026'), null)
  assert.equal(parseIsoDate('2024-02-29') !== null, true)
  assert.equal(parseIsoDate('2026-02-29'), null)
})

test('QuickBooks A/R aging: detects columns, maps customers, skips zero and total rows, reports unknown names and bad dates', () => {
  const p = previewAccounting(fixture('quickbooks-ar-aging.synthetic.csv'), {
    preset: 'quickbooks_ar',
    ownWallet: OWN,
    partyWallets: { 'Synthetic Customer Beta': B, 'Synthetic Customer, Gamma': C, 'Synthetic Customer Delta': D, 'Synthetic Customer Epsilon': E },
    asset: 'FUSD',
  })
  assert.deepEqual(p.columns.missing, [])
  assert.equal(p.accepted.length, 2)
  assert.deepEqual(
    p.accepted.map((r) => [r.reference, r.debtor, r.creditor, r.amount]),
    [
      ['SYN-QB-001', B, OWN, parseAmount('1200.00')],
      ['SYN-QB-002', C, OWN, parseAmount('850.50')],
    ],
  )
  assert.ok(p.accepted.every((r) => r.partialOk === false && r.asset === 'FUSD'))
  assert.equal(p.skipped, 2, 'the zero-balance row and the Total line are skipped, not errors')
  assert.deepEqual(p.unmapped, ['Synthetic Customer Unknown'])
  assert.deepEqual(
    p.errors.map((e) => `${e.line}:${e.field}`),
    ['5:party', '6:due_at'],
    'the unknown customer is on line 5 and the impossible date on line 6',
  )
})

test('Xero A/R aging: duplicate reference and impossible due date are row errors; amounts with separators are read', () => {
  const p = previewAccounting(fixture('xero-aged-receivables.synthetic.csv'), {
    preset: 'xero_ar',
    ownWallet: OWN,
    partyWallets: { 'Synthetic Customer Beta': B, 'Synthetic Customer Delta': D, 'Synthetic Customer Epsilon': E },
    asset: 'FUSD',
  })
  assert.deepEqual(p.columns.missing, [])
  assert.deepEqual(
    p.accepted.map((r) => [r.reference, r.debtor, r.amount]),
    [
      ['SYN-XR-101', B, parseAmount('1200.00')],
      ['SYN-XR-102', D, parseAmount('75.25')],
    ],
  )
  assert.equal(p.skipped, 2, 'the zero row and the Total line')
  assert.deepEqual(
    p.errors.map((e) => `${e.line}:${e.field}`),
    ['4:reference', '5:due_at'],
    'the repeated SYN-XR-101 is line 4 and the impossible due date is line 5',
  )
})

test('missing columns stop the preview with one header error and nothing accepted', () => {
  const p = previewAccounting('Name,Amount\nSynthetic Customer Beta,10.00\n', {
    preset: 'quickbooks_ar',
    ownWallet: OWN,
    partyWallets: { 'Synthetic Customer Beta': B },
    asset: 'FUSD',
  })
  assert.equal(p.accepted.length, 0)
  assert.equal(p.errors.length, 1)
  assert.equal(p.errors[0].field, 'header')
  assert.ok(p.columns.missing.includes('reference'))
  assert.ok(p.columns.missing.includes('dueAt'))
})

test('payables flip the direction: we are the debtor, the vendor is the creditor', () => {
  const text = 'Vendor,Bill Number,Due Date,Balance Due\nSynthetic Vendor One,BILL-1,2027-01-15,250.00\n'
  const p = previewAccounting(text, { preset: 'quickbooks_ap', ownWallet: OWN, partyWallets: { 'Synthetic Vendor One': C }, asset: 'FUSD' })
  assert.equal(p.errors.length, 0, JSON.stringify(p.errors))
  assert.deepEqual([p.accepted[0].debtor, p.accepted[0].creditor], [OWN, C])
})

test('the vendor or customer cannot be our own wallet, and a name such as "constructor" is not a wallet', () => {
  const text = 'Name,Num,Open Balance,Due Date\nSelf,R-1,5.00,2027-01-01\nconstructor,R-2,5.00,2027-01-01\n'
  const p = previewAccounting(text, { preset: 'quickbooks_ar', ownWallet: OWN, partyWallets: { Self: OWN }, asset: 'FUSD' })
  assert.equal(p.accepted.length, 0)
  assert.deepEqual(
    p.errors.map((e) => e.field),
    ['party', 'party'],
  )
  assert.deepEqual(p.unmapped, ['constructor'])
})

test('negative balances (credits) and malformed amounts are row errors', () => {
  const text = 'Name,Num,Open Balance,Due Date\nSynthetic Customer Beta,R-1,-5.00,2027-01-01\nSynthetic Customer Beta,R-2,abc,2027-01-01\n'
  const p = previewAccounting(text, { preset: 'quickbooks_ar', ownWallet: OWN, partyWallets: { 'Synthetic Customer Beta': B }, asset: 'FUSD' })
  assert.equal(p.accepted.length, 0)
  assert.deepEqual(
    p.errors.map((e) => e.field),
    ['amount', 'amount'],
  )
})

test('a customer whose name starts with "Total" and has an invoice number is still an invoice', () => {
  const text = 'Name,Num,Open Balance,Due Date\nTotal Foods Ltd,R-9,5.00,2027-01-01\n'
  const p = previewAccounting(text, { preset: 'quickbooks_ar', ownWallet: OWN, partyWallets: { 'Total Foods Ltd': B }, asset: 'FUSD' })
  assert.equal(p.accepted.length, 1)
  assert.equal(p.skipped, 0)
})

test('presets are all marked unverified until checked against a real export', () => {
  for (const preset of Object.values(PRESETS)) assert.equal(preset.verified, false)
})
