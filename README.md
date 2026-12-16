# FlowNet: multilateral invoice settlement on Stellar Testnet

Three companies owe each other 10, 8 and 7 (25 in total). A can put in only 1.
FlowNet proposes clearing 23 of the 25, pays C a net 1 from the vault and records
that A still owes B 2. Each party approves exactly its own change before
anything runs. One Soroban call then updates every invoice and makes every
payout. Either all of it succeeds or none of it does.

> **Status: testnet prototype.** It is deployed on Stellar **Testnet** only and
> has **not been audited**. There is no Mainnet deployment and no real money.
> Testnet runs use **FUSD, a simulated test asset**, because Circle's Testnet
> USDC is only available from a captcha faucet. All data is synthetic: demo
> wallets A–E and no real companies or invoices.

## Deployment (Stellar Testnet)

| Item | Value |
|---|---|
| Network | Test SDF Network ; September 2015 (network_id `cee0302d…d472`), protocol 30 |
| FlowNet contract | [`CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ`](https://stellar.expert/explorer/testnet/contract/CBB7QSXB7FAVFT4ZUYH3GV2HCUOJSNKSN7AFYFXTRMOJ5A7FSGOUXQUZ) |
| Deploy transaction | [`561370c1…6250c`](https://stellar.expert/explorer/testnet/tx/561370c10dc13f4b3cfb96a83f501e024bb2c72fc154e9bc1924b15ab9a6250c), ledger 6265094, 2026-12-15 |
| WASM SHA-256 | `4b97e759d165d120b4e462d3adf5a77754727195bb3beaf35531bbab7cd1120f` |
| Token (SAC) | [`CBJBGJUIQYN7TXVIWKBWA4FAZJWJJDGUSV47H3S5VHC4LK7PAMHNUNCU`](https://stellar.expert/explorer/testnet/contract/CBJBGJUIQYN7TXVIWKBWA4FAZJWJJDGUSV47H3S5VHC4LK7PAMHNUNCU): `FUSD:GC4EUOTY…ZW4X`, 7 decimals, **simulated** |
| Admin | None. The constructor takes only the token and limits; no account can change the contract or move vault funds. |
| Limits | 4 members, 6 lines, 3 receivers per plan; approval window 5 min to 24 h |

All public values live in [config/testnet.json](config/testnet.json). The web
app, scripts, indexer and verifier all read that file.

## What is in the repository

| Path | What it is |
|---|---|
| [contracts/flownet](contracts/flownet) | Soroban contract (Rust, soroban-sdk 30): invoice, vault, plan and settlement modules, 28 tests |
| [packages/schema](packages/schema) | Shared TypeScript: amounts, canonical hashes (plan, invoice, receipt), codecs, bigint solver port, CSV checks, RPC helpers |
| [packages/verifier](packages/verifier) | Independent verifier (CLI and browser) for evidence bundles |
| [apps/web](apps/web) | Landing page (`/`) and the Testnet app (`/overview`, `/invoices`, `/network`, `/simulator`, `/vault`, `/settlements`, `/benchmark`, `/evidence`, `/verify`) |
| [scripts](scripts) | Testnet scenario runner, direct-RPC recovery tools (cancel, expire, withdraw), evidence publisher |
| [workers/indexer](workers/indexer) | getEvents indexer with cursor checkpoints and balance reconciliation |
| [services/solver](services/solver) | JSON wrapper around the reference `solver.py` |
| [evidence](evidence) | Evidence bundles from the Testnet runs, plus test logs |
| [solver.py](solver.py), [compare.py](compare.py), [test_solver.py](test_solver.py) | Original reference solver and local comparison (starter material) |
| [docs](docs) | Architecture, deployment, limitations, interview status |

## Run it

Requirements: Node ≥ 22.18 (tested on 24.18), Python 3.12+. For the contract you also need Rust 1.99 with the
`wasm32v1-none` target and Stellar CLI 30.

```bash
npm install          # one lockfile for the whole workspace
npm run dev          # http://localhost:5173  (landing at /, app at /overview)
```

The app reads Testnet directly through public RPC and Horizon; there is no
backend to start. To sign, click **Connect wallet** and pick any Stellar wallet
offered by [Stellar Wallets Kit](https://stellarwalletskit.dev/): Varial
(formerly Freighter), xBull, Albedo, Lobstr, Rabet, Hana, MetaMask (Stellar
account), Ledger and others. Switch the wallet to Testnet first. Some wallets
cannot report their network (Albedo, Lobstr). For every wallet, the app checks
the returned signature before sending. It must be from the connected account,
over the Testnet hash of the exact transaction you reviewed; otherwise nothing
is sent ([signCheck.ts](apps/web/src/app/signCheck.ts)). Without a wallet, you can
view any address read-only, and the Simulator has a **10/8/7 simulation**
mode, labelled as such, that needs no wallet and sends nothing.

```bash
npm test             # schema 15, verifier 9, web 12 tests
cargo test           # contract: 28 tests including golden hash vectors
npm run build        # production build of the web app
python3 test_solver.py && python3 compare.py   # reference solver, local only
```

## Verify by ID

Every Testnet run writes an evidence bundle (spec §13): `manifest.json`,
`invoices.json`, `plan.json`, `approvals.json`, `before.json`, `after.json`,
`tx.json`, `events.jsonl`, `metrics.csv` and `SHA256SUMS`.

```bash
# full check: files, hashes, arithmetic, optimality, then the same claims against Testnet RPC
npm run verify -- evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z
# bundle only, no network (can only ever say VERIFIED_LOCAL)
npm run verify -- evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z --offline
```

Exit codes: `0` verified within the requested scope, `1` data mismatch, `2` not
enough evidence. Labels: `VERIFIED_ONCHAIN`, `VERIFIED_LOCAL`, `PARTIAL`,
`ARCHIVE_ONLY` (history older than the RPC window), `DATA_MISMATCH`.

In the browser, **/verify** runs the same checks:

- **By plan hash:** reads the plan from the contract and recomputes its hash, nets and receipt digest locally.
- **By transaction hash:** looks the transaction up on RPC and finds the bundle that contains it.
- **By bundle:** checks the files you select. Nothing is uploaded.

To re-check the canonical settlement yourself:

- Plan hash: `ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27`
- Settle transaction: [`ae3901920ecfd580…dd586d`](https://stellar.expert/explorer/testnet/tx/ae3901920ecfd580601db297e1f18182fdc415872746075b15a19f0095dd586d) (sent by D, a non-member: settle needs no member signature)

## Testnet runs

Each scenario below was run **once** on 2026-12-15 with demo wallets A–E. Every
bundle was re-verified with `npm run verify`; the outputs are in
[evidence/test-logs/verifier.log](evidence/test-logs/verifier.log).

| Run | Scenario | Acceptance | Tx sent / ok | Rejected in simulation (no hash) | G cleared | L funding | Verifier |
|---|---|---|---|---|---|---|---|
| [canonical](evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z) | 10/8/7, A funds 1 | T08 T09 T10 T15 T18 | 18 / 18 | 4 | 23 | 1 | VERIFIED_ONCHAIN |
| [canonical-group2](evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z-group2) | D/E group, E never approves | T18 | 6 / 6 | 0 | 0 | 0 | PARTIAL (by design: plan stays Approving) |
| [zero](evidence/2026-12-15-p30-L6265094/zero-20261215T154604Z) | 10/8/7, no funding | T11 | 11 / 11 | 0 | 21 | 0 | VERIFIED_ONCHAIN (no SAC transfer) |
| [full](evidence/2026-12-15-p30-L6265094/full-20261215T154755Z) | 10/8/7, A funds 3 | T12 | 12 / 12 | 0 | 25 | 3 | VERIFIED_ONCHAIN |
| [t27](evidence/2026-12-15-p30-L6265094/t27-20261215T155001Z) | A deposits 3, plan uses 1 | T27 | 12 / 12 | 0 | 23 | 1 | VERIFIED_ONCHAIN |
| [cancel](evidence/2026-12-15-p30-L6265094/cancel-20261215T155419Z) | Locked funds, refused withdraw, cancel, withdraw | T07 | 11 / 11 | 2 | 0 | 0 | VERIFIED_ONCHAIN · PLAN_CANCELLED |
| [expire](evidence/2026-12-15-p30-L6265094/expire-20261215T155558Z) | Release by `expire`, no server | T16 T19 | 11 / 11 | 2 | 0 | 0 | VERIFIED_ONCHAIN · PLAN_EXPIRED |

Amounts are in FUSD. Rejections were caught in simulation, so they have no
transaction hash and were never sent. The spec's Testnet target was 3
independent runs of 10 scenarios. **It is not met:** this is 7 runs of 6
scenarios. Two transactions sit outside any bundle: a manual cancel of a plan
left by an interrupted run, and a withdraw of 3 FUSD. Both are described in
[docs/limitations.md](docs/limitations.md).

## Definition of Done (spec §1.2)

| ID | Requirement (short) | Status | Evidence |
|---|---|---|---|
| F01 | Three wallets create and confirm three obligations; both sides see the same document hash | PASS | Testnet: [canonical invoices.json](evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/invoices.json) (created by creditor, accepted by debtor, `doc_commitment` on chain). Contract tests `t01`, `t02`. The web Inspect tab rechecks a file against its commitment (T03) |
| F02 | CSV import with preview and per-row checks; nothing sent automatically | PASS | `previewCsv` tests in [schema.test.ts](packages/schema/src/schema.test.ts); /invoices → Import CSV. Each row needs its own wallet signature |
| F03 | Deposit and withdraw the right asset; locked shown separately; recovery after expiry without a backend | PASS | Testnet: [cancel](evidence/2026-12-15-p30-L6265094/cancel-20261215T155419Z), [expire](evidence/2026-12-15-p30-L6265094/expire-20261215T155558Z) (direct RPC via `scripts/expire.ts`, `scripts/withdraw.ts`). Tests `t07`, `deposit_withdraw_auth_tree`, `withdraw_by_someone_else_is_refused`, `t26` |
| F04 | All five funding levels; before and after per invoice | PASS | Contract test `t10_t11_t12_five_funding_levels`; solver parity with `solver.py` ([solver.test.ts](packages/schema/src/solver.test.ts)). Testnet runs at 0, 1 and 3 FUSD, plus 3 deposited with 1 used (t27). /simulator shows per-invoice before, applied and after |
| F05 | Every party approves the same plan hash at different times, including a zero-net party | PASS | Testnet canonical [approvals.json](evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/approvals.json): B approves with net 0. Test `t08` |
| F06 | One call settles the group; invoices and token transfers succeed or revert together | PASS | Testnet canonical settle tx (above). Test `t17_failed_payout_reverts_everything` |
| F07 | Cancel, expiry, rejection, insufficient funds, dispute and stale data all have a path | PASS | Testnet cancel and expire runs. Tests `reject_void_and_dispute_paths`, `t13`, `t14` (stale version), `t16`, `dispute_blocked_while_locked`; insufficient funds: `proposal_guards` (approve without enough available is refused) and the Testnet cancel run (withdrawing locked funds is refused in simulation, `simulation_rejections` in its tx.json) |
| F08 | Two independent groups; a stuck group does not block the other; separate export and verification | PASS | Testnet canonical + [group2](evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z-group2) (verifier: PARTIAL, PLAN_APPROVING). Test `t18` |
| F09a | Wallet-free demo, labelled as simulation | PASS | /simulator → "10/8/7 simulation"; landing simulator. Both are local and send nothing |
| F09b | Testnet mode reports success only after network confirmation | NOT_RUN | Implemented in [tx.tsx](apps/web/src/app/tx.tsx): simulate, review, sign, save hash, then poll for confirmation, with an "unconfirmed" state after 60 s. Not yet exercised end to end with a real wallet extension. The returned signature is checked against the Testnet hash before sending (5 unit tests in [signCheck.test.ts](apps/web/src/app/signCheck.test.ts)) The scripted flow (`scripts/run-demo.ts`) uses the same `submit`/`waitFor` code and only records confirmed results |
| F10 | Public rerun instructions, source, test logs, evidence and limitations | PASS | This README, [evidence/test-logs](evidence/test-logs), [evidence](evidence), [docs/limitations.md](docs/limitations.md) |

## Acceptance tests (spec §12)

| Case | Status | Where |
|---|---|---|
| T01 T02 T04 T05 T13 T14 T15 T17 T23 T25 T26 T28 | PASS (contract tests) | [cargo-test.log](evidence/test-logs/cargo-test.log) |
| T07 T08 T09 T10 T11 T12 T16 T18 T19 T27 | PASS (contract tests **and** Testnet run) | tests above + Testnet runs table |
| T03 | PASS (unit), NOT_RUN in a browser session | `docCommitment` golden vectors; /invoices Inspect |
| T06 | NOT_RUN as a scripted case | The web app blocks signing on another network and warns about a missing or unauthorised trustline; `scripts/preflight.ts` checks the asset issuer and decimals |
| T20 | NOT_RUN | Hash is stored before sending, and resubmission is never automatic. A real RPC timeout was not reproduced |
| T21 | PASS | [workers/indexer/t21.sh](workers/indexer/t21.sh) restarts from a 2-page-old checkpoint: 90 events, 0 duplicates, balances equal to RPC. [Logs](evidence/2026-12-15-p30-L6265094/indexer-t21) |
| T22 | NOT_RUN | Entries extend their TTL on every write, and `keep_alive` exists. No entry was archived during testing |
| T24 | PASS | [verifier.test.ts](packages/verifier/src/verifier.test.ts): changed hash, network and amount are each reported on the right field |

## Hashes and units

- **Amounts:** 1 unit = 10⁻⁷. They are bigint everywhere in code and decimal strings in JSON.
- **Hash format:** each hash is SHA-256 of the XDR of an `ScVal` vector that starts with a domain tag:
  - Invoice ID: `FN/INV/1`
  - Plan hash: `FN/PLAN/1`. It covers network, contract, token, proposer, nonce, expiry and the sorted lines `(invoice_id, expected_version, applied)`.
  - Receipt digest: `FN/RCPT/1`
- **Golden vectors:** Rust writes [golden.json](packages/schema/vectors/golden.json), and TypeScript must reproduce it byte for byte.

## What is simulated or missing

- **FUSD** is a test asset issued by a key generated for this project. It has no value and is not USDC.
- **No API or PostgreSQL service.** The spec's backend (Fastify and PostgreSQL) was not built. Instead:
  - The browser reads contract events and state straight from RPC.
  - CSV files are processed in the browser.
  - Document files never leave the user's machine. Only the salted commitment goes on chain.
  - The standalone indexer covers T21.
- **No user interviews.** None have been run yet ([docs/interviews.md](docs/interviews.md)). Nothing here claims market validation.
- **No fee or time savings claim.** We have not measured them against an equivalent process.

More detail: [docs/architecture.md](docs/architecture.md),
[docs/deploy.md](docs/deploy.md), [docs/limitations.md](docs/limitations.md).

FlowNet is not affiliated with, sponsored or endorsed by the Stellar Development Foundation.
