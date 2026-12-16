# Accounting export fixtures (synthetic)

These files are invented. The customer names, invoice numbers, amounts and wallets are
made up for tests. They follow the column names of the presets in
`packages/schema/src/accountingCsv.ts`, which come from public third-party guides,
**not** from a real QuickBooks or Xero export.

Each preset stays marked "unverified" until someone exports a real report and checks its
headers (TODO (human)). Until then these fixtures prove the parser and the validation
rules, not that the presets match any product's output.
