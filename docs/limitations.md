# Limitations and open items

This is a testnet prototype. It has **not been audited** and must not hold real value.

## Scope

- **Network and asset.**
  - Testnet only; Mainnet is out of scope.
  - One token per deployment.
  - No fiat, lending or payment guarantee.
- **Plan size.** The contract limits each plan to 4 members, 6 lines and 3 receivers. Larger groups must be split.
- **Planner.** [planner.ts](../packages/schema/src/planner.ts) is greedy. Its tests check invariants (balance, limits, no duplicate lines, funding within budget). They do not prove that it finds the best split of every network. The `/planner` page uses one liquidity value for every wallet. Per-wallet budgets are not built.
- **Live deployment.** Vercel production is at https://flownet-alpha.vercel.app, deployed from the local folder with the Vercel CLI. It is not built from a Git push. GitHub Pages has not been run.
- **Pilot page.** The contact form stays disabled until `VITE_PILOT_EMAIL` is set at build time. The liquidity figure on the page is an estimate from the user's CSV, labelled as such.
- **Test asset.** FUSD is a test asset issued by a project key. It has no value and is not USDC. Circle's Testnet USDC comes only from a captcha faucet, which could not be automated.
- **Identity.** One business is one Stellar account. Legal identity, signing authority and whether an offset is legally effective are outside the system.
- **Privacy.** Testnet is public:
  - Visible to anyone: addresses, amounts, due dates and who owes whom.
  - Kept off chain: documents. Only a salted commitment is stored.

## Not built (spec fallback)

- **No API or PostgreSQL service** (spec §9.2 and §9.3). The browser reads RPC directly and processes CSV files locally.
  Testnet helper functions only: `/api/faucet`, `/api/counterparty` (demo wallets B and C), `/api/audit` and `/api/health` run as Vercel functions ([serverless.md](serverless.md)). They hold demo keys in Vercel environment variables, never read or store user data, and the app works without them.
- **No shared off-chain data.**
  - Off-chain references and labels exist only in the browser that entered them.
  - Another browser sees invoice IDs, not reference names, unless it imports the same CSV.
- **Indexer.** The indexer is a CLI with a JSON checkpoint. The web app does not use it.
- **CSV presets.** Column mappings for QuickBooks, Xero and MISA are not built. Only the app's own CSV layout is supported. Real export headers have not been researched.
- **Benchmark (§11.2).** The extended benchmark (larger topologies, p50/p95 timing) was not run. The /benchmark page shows only the starter comparison and the Testnet runs.

## RPC history window and the event archive

- **Testnet RPC keeps about 7 days of events** (120 960 ledgers). The contract
  starts at ledger 6 265 094 (15/12/2026), so the events of the canonical run
  leave public RPC around 22/12/2026. The app finds invoices and plans through
  events, so without help its lists would shrink while balances stayed right.
- **Event archive.** `npm run archive:update` reads every contract event from
  `start_ledger` with `getEvents` and writes `apps/web/public/archive/events.jsonl`
  (event id, ledger, tx hash, topics and value as raw XDR and decoded) and
  `manifest.json` (covered ledger range, event count, SHA-256, time, RPC URL). It
  appends only and stops with an error, instead of writing a partial file, if
  RPC no longer holds the ledgers it needs. `.github/workflows/archive.yml` runs
  it every 6 hours and commits new events.
- **How the app uses it.** The archive is loaded first and its SHA-256 and XDR
  are checked; events newer than the archive come from RPC; both are merged by
  event id. Current invoice, plan and vault state is always read from contract
  storage, never from the archive. If an archived invoice is missing from
  storage, or an archived settlement's plan is not Settled, the app shows
  `DATA_MISMATCH`. "Lists may be incomplete" appears only when some ledgers are
  in neither the archive nor RPC.
- **Verifier.** `npm run verify -- <bundle> --archive` and the archive option on
  `/verify` accept transactions that have left RPC when each is in the archive
  and the current contract state still matches the bundle: verdict
  `ARCHIVE_VERIFIED`. Token transfer events of old settlements are not in the
  archive (it holds FlowNet contract events only), so that check reads
  `UNCHECKED` for them.
- **Limits.** The archive is as trustworthy as the RPC that produced it and the
  git history that holds it; it is not a consensus proof. If SDF resets Testnet,
  contract storage is wiped too: the archive then cannot be checked against
  anything, and the committed evidence bundles (with their recorded state and
  transaction hashes) are the last proof of what happened.

## Testing gaps

- **Fewer Testnet runs than targeted.** The target was 3 independent runs of 10 scenarios. Each of 6 scenarios was run once, for 7 bundles in total.
- **Not run:**
  - T06: wrong network, issuer or trustline, as a scripted case.
  - T20: real RPC timeout.
  - T22: archived entry restore.
  - Browser signing with wallets other than Hana (F09b passed with Hana on 2026-12-16). WalletConnect is not enabled because it needs a project ID.
- **User flows.** The web flows were exercised headless with a watch-only address. One person signed a trustline and a deposit by hand with Hana. Approve, propose and settle have not yet been signed through the browser; they were run by script.
- **Offline end-to-end.** `npm run e2e` runs 28 tests against an RPC mock built from committed evidence. It does not reach Testnet. The live variant (`npm run e2e:live`) has not been run.
- **CI.** [.github/workflows/ci.yml](../.github/workflows/ci.yml) is in the repository. No run on GitHub has been recorded.
- **MCP.** Tests run in-process and over stdio by hand. No session with a real AI client (Claude Desktop, Cursor) has been recorded. See [mcp.md](mcp.md).
- **Not set up:** Prettier, and strict TypeScript for `packages/schema`, `packages/verifier` and `packages/mcp`. `tsc` on `packages/mcp` ran out of memory in this environment, so it has not been typechecked.
- **Contract test harness.** Contract tests use the Soroban test environment. The authorization tests assert the real `env.auths()` tree; `mock_all_auths` is not the only evidence.

## Transactions outside any bundle

An earlier interrupted scenario left a plan with 1 FUSD locked. Two
transactions cleaned this up, outside any bundle:

1. **Cancel by B** of plan
   `8f0b5003e6fb7c51582c65122cd05681f02e303e4f82b192ac03912d57e118a8`.
   Transaction
   [`4004dcf1ce3bb0fa2aabf818b8f6d667ee25f2afa400acf92ce1b7d2ec932b9c`](https://stellar.expert/explorer/testnet/tx/4004dcf1ce3bb0fa2aabf818b8f6d667ee25f2afa400acf92ce1b7d2ec932b9c),
   ledger 6265276.
2. **Withdrawal by A** of 3 FUSD.
   Transaction
   [`9c2ecd231be36b5dc3a18a0b88d5f2858619e9d444855beeec849490f8dea287`](https://stellar.expert/explorer/testnet/tx/9c2ecd231be36b5dc3a18a0b88d5f2858619e9d444855beeec849490f8dea287),
   ledger 6265278.

After this, the scenario runner was changed to reset the fixture at the start
of each run: it withdraws any leftover available balance and stops if any funds
are still locked. The indexer counts both transactions when it reconciles
balances.

## Claims we do not make

- No claim of fee, time or transaction-count savings. Equivalent processes were not measured end to end.
- No claim of market validation. No interviews have been run yet ([interviews.md](interviews.md)). Market notes use only the sources listed in [market.md](market.md).
- No claim that the planner finds the best split for every network.
- No affiliation with, or sponsorship or endorsement by, the Stellar Development Foundation or Circle.
