# UX pass: first visit without a wallet

## Pass of 18 Dec 2026: speed, phone layout, no-wallet buttons

Written for: the hackathon judges and the people maintaining the app.

- `before-2026-12-18/`: the app at commit `186a7b4` (event archive in, nothing else of this pass).
- `after-2026-12-18/`: the app at the commits below.
- Both sets read live Testnet on 18 Dec 2026, so the numbers on them follow the ledger. Ten pages (landing, Overview, Invoices, Network, Vault, Settlements, settlement `ef66b6…1c27`, Planner, Verify, For judges) at 375, 768 and 1440 px, in light and dark, as JPEG.

### Measured first open of /overview (no wallet, no saved copy)

| | Before (`186a7b4`) | After |
|---|---|---|
| Time to numbers, offline mock with 300 ms per RPC call (median of 5) | 5.1 s | 1.0 s |
| RPC requests before the numbers show (mock) | 80 (39 `getLedgerEntries`, 39 `simulateTransaction`, `getEvents`, `getHealth`) | 2 (`getEvents`, one batched `getLedgerEntries`) |
| Time to numbers, live Testnet RPC (median of 3) | 6.1 s | 1.4 s |
| RPC requests, live Testnet | 82 to 84 | 2 |
| JavaScript loaded by /overview, gzip | 334 kB (16 files) | 337 kB (16 files) |
| Largest chunk, gzip | 118 kB | 118 kB |

Times are taken inside the page (`performance.now()` from navigation start) when the Overview grid is filled, with the same mock and one browser at a time. The Wallets Kit chunk (91 kB gzip) was already loaded only on Connect before this pass; JS size did not change. `apps/web/e2e/perf.spec.ts` keeps the budget: under 2 s and at most 10 RPC requests.

### What changed

| Commit | What changed |
|---|---|
| `67277b5`, `045b4af` | One batched `getLedgerEntries` for every invoice, plan, receipt, the liability and the contract balance, started with `getEvents`; simulation stays as the fallback |
| `5ac24b2` | Last good snapshot saved in IndexedDB: a later visit shows it at once, labelled "Data at ledger X, saved on this device", with writes paused until the sync ends |
| `60029d3`, `65f4f6d` | Without a wallet the main button is "View as demo wallet A (read-only)", then "Connect wallet"; Create invoice, Deposit, Propose, Approve, Settle and "Get test FUSD" are secondary, say what the wallet is for, and open Connect |
| `00bf2c4` | Tab words from 1100 px; icons with a tooltip on hover and focus from 768 to 1099 px; phone sheet menu; the wallet button reads "Connect" |
| `f13e702` | Phone cards: three lines, no card inside a card, tap opens the details; seven invoice cards fit at 375 × 812 (two before) |
| `5ea8410` | Skeletons shaped like each page; "Reading Testnet… (ledger X)" after 3 s |
| `c4ee444` | Phone tab bars scroll with snap and edge fades; the active tab is centred |
| `ccec75f` | Local times with their zone ("15 Dec 22:41 GMT+7"), UTC in the tooltip; every amount carries FUSD |
| `401524c`, `d39f61a` | Nested radius tokens, container-sized stat tiles, balanced headings, colours from tokens |

### Automated checks

- axe (WCAG 2 A and AA): no serious or critical violation on the ten pages above, in light and in dark (`ux.spec.ts`).
- No page-level horizontal overflow at 375, 768 and 1440 px (`ux.spec.ts`, `mobile.spec.ts`).
- Nav words at 1440 and 1100 px, tooltips below 1100 px (`nav.spec.ts`); four or more invoice cards at 375 × 812 (`mobile.spec.ts`); no-wallet primary button (`first-visit.spec.ts`).
- Status colours, measured from the theme tokens: 4.8:1 or more in light and dark.

To regenerate: build and serve the app, then from `apps/web`:
`E2E_PORT=<port> UX_LIVE=1 UX_SHOT_DIR=../../docs/ux/after-<date> npx playwright test e2e/ux.spec.ts --project=chromium -g overflow`.

## Earlier pass

Written for: the hackathon judges and the people maintaining the app. The
screenshots are real Testnet reads taken on the day of the pass, so the
numbers on them change with the ledger.

## What was checked

- `before/`: the app at commit `af87233`, read from live Testnet.
- `after/`: the app after the commits listed below, read from live Testnet.
- Nine pages at 375, 768 and 1440 px: landing, Overview, Invoices, Network,
  Vault, Settlements, one settlement (`ef66b6…1c27`), Planner, Verify.
- Automated checks (run in `apps/web/e2e/ux.spec.ts`, `first-visit.spec.ts`,
  `rpc-resilience.spec.ts`): no page-level horizontal overflow at each width;
  no serious or critical axe violation (WCAG 2 A and AA); no "Nothing here yet"
  or zero shown while the RPC is down.

To regenerate the screenshots: `UX_LIVE=1 UX_SHOT_DIR=docs/ux/after npx playwright test e2e/ux.spec.ts -g overflow`
from `apps/web`. The offline suite uses the RPC mock, which returns no
events, so it shows empty lists; use `UX_LIVE=1` for screenshots.

## Commits

| Commit | What changed |
|---|---|
| `aea072f` | Loading skeleton, reconnecting note and error with Retry on contract pages; "View as demo wallet A (read-only)" in the sidebar and empty states; wallet-gated buttons open Connect wallet; amounts carry FUSD; short UTC dates with the full time in the tooltip; card layout under 640 px; edge hint and sticky first column on wide tables; "Copied" toast |
| `155af6a` | Settlement page: banner for a settled plan, "Hash matches (recomputed in this browser)" chip, Verify button, deadline hidden once settled |
| `5b8d244` | Landing: og:image and twitter:image (1200×630, from `apps/web/public/og/flownet-og.svg`), summary_large_image card, Launch App visible on phones, GitHub icon moved into the menu under 480 px, Mainnet FAQ names USDC or EURC |
| `5cd7854` | Phone header with the logo and a ledger dot; 44 px touch targets; focus ring in the app; transaction dialog takes focus, traps Tab, closes on Escape, returns focus |
| `6d3283a` | Landing stylesheet loads only on `/` (68 kB chunk); shared primitives moved to `base.css` |
| `a480605` | Card rows size themselves (1 px overflow fixed); outage test also checks for false empty states |

## Contrast (measured, WCAG AA needs 4.5:1 for body text)

| Text on background | Ratio |
|---|---|
| `--text-muted` #586b72 on app background #f6f8fa | 5.24 |
| `--text-muted` on white | 5.58 |
| `--primary` #006b60 on `--primary-light` #ddf5ee | 5.61 |
| `--success` #007a56 on `--success-bg` | 4.77 |
| `--error` #b42318 on `--error-bg` | 5.75 |

All pass. No token was changed.

## Decisions

- **Language.** The app and landing are in English, as they were; the
  Vietnamese examples in the brief (e.g. "Đang kết nối lại Testnet…") were
  translated into the same English wording ("Reconnecting to Testnet…"). The
  UI copy was not changed to Vietnamese.
- **Wallet-gated buttons** stay enabled when no wallet is connected. Clicking
  one opens Connect wallet; the line beside it says what the wallet is for.
  Signing still goes through the same Stellar Wallets Kit path.
- **Demo wallet A** is watched read-only (a public G-address), never signed
  with. It is the only address the app pre-fills.
- **Simulated-asset label** in the transaction review dialog and on the
  settlement page is kept. The question of removing it is still open.

## Not done

- **Dark mode** (optional in the brief): not started. `NOT_RUN`.
- **Token consolidation**: new CSS uses tokens; existing spacing, radius and
  shadow values in `landing.css` were not rewritten. One `!important` remains
  in `landing.css`, which was left alone.
- **Dialog focus test**: the focus trap and Escape handling are checked by
  lint and typecheck only. Reaching the dialog needs a connected wallet, which
  the offline suite cannot give. `NOT_RUN` as an automated test.
- **Live wallet session**: the wallet flows were not exercised in a browser
  this pass. The UI checks use read-only Testnet data.
- **Chunk sizes**: the `AppRoot` CSS chunk is 20 kB and the landing chunk is
  68 kB; both are under the 500 kB rule.
