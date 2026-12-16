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

## Quickstart for judges

Run the app locally with one command after installing (requires Node 22.18+):

```bash
npm ci && npm run dev        # http://localhost:5173 (landing at /, app at /overview)
```

| What to check | Where | Value |
|---|---|---|
| Live app | https://flownet-alpha.vercel.app (Vercel production, public without login) | Set in `live_url` in [config/testnet.json](config/testnet.json). The site runs on Testnet only |
| Canonical plan hash | /verify → By plan hash | `ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27` |
| Canonical settle transaction | [stellar.expert](https://stellar.expert/explorer/testnet/tx/ae3901920ecfd580601db297e1f18182fdc415872746075b15a19f0095dd586d) (ledger 6265178) | `ae3901920ecfd580…dd586d`, sent by a non-member, which settle allows |
| Re-verify the bundle | terminal, no network | `npm run verify -- evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z --offline` (expect exit 0, `VERIFIED_LOCAL`) |
| Re-verify against Testnet | terminal, needs network | same command without `--offline` (expect `VERIFIED_ONCHAIN`) |
| Offline proof on every bundle | terminal | `npm run verify:offline` (expects exit 0 for each bundle, and exit 2 for the group2 bundle, which is PARTIAL by design) |
| Test suites | terminal | `npm test`, `cargo test`, `python3 test_solver.py`, `npm run e2e` |

To sign a transaction, you need a Stellar wallet switched to Testnet. Without a
wallet you can still browse, view any address read-only, and use the
**10/8/7 simulation** on /simulator. The simulation is labelled as such and sends
nothing.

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
| [packages/schema](packages/schema) | Shared TypeScript: amounts, canonical hashes (plan, invoice, receipt), codecs, bigint solver, group planner, CSV checks, RPC helpers, contract error map |
| [packages/verifier](packages/verifier) | Independent verifier (CLI and browser) for evidence bundles |
| [packages/mcp](packages/mcp) | MCP server for AI agents: reads, planning, verification, and unsigned transaction builds. It never signs or submits. See [docs/mcp.md](docs/mcp.md) |
| [apps/web](apps/web) | Landing page (`/`) and the Testnet app: `/overview`, `/invoices`, `/network`, `/simulator`, `/planner`, `/vault`, `/settlements`, `/benchmark`, `/evidence`, `/verify`, `/pilot` |
| [apps/web/e2e](apps/web/e2e) | Playwright suite. Runs offline against a mocked Testnet RPC built from committed evidence |
| [scripts](scripts) | Testnet scenario runner, direct-RPC recovery tools (cancel, expire, withdraw), evidence publisher |
| [workers/indexer](workers/indexer) | getEvents indexer with cursor checkpoints and balance reconciliation |
| [services/solver](services/solver) | JSON wrapper around the reference `solver.py` |
| [evidence](evidence) | Evidence bundles from the Testnet runs, plus test logs and one manual wallet record |
| [solver.py](solver.py), [compare.py](compare.py), [test_solver.py](test_solver.py) | Reference solver and local comparison (starter material, origin TODO (human)) |
| [docs](docs) | Architecture, deployment, limitations, MCP, market notes, interview protocol |

## Run it

Requirements: Node ≥ 22.18 (tested on 24.18), Python 3.12+. For the contract you
also need Rust 1.99 with the `wasm32v1-none` target and Stellar CLI 30.

```bash
npm ci               # install from the lockfile
npm run dev          # http://localhost:5173
```

The app reads Testnet directly through public RPC and Horizon; there is no
backend to start. To sign, click **Connect wallet** and pick any Stellar wallet
offered by [Stellar Wallets Kit](https://stellarwalletskit.dev/): Varial
(formerly Freighter), xBull, Albedo, Lobstr, Rabet, Hana, MetaMask (Stellar
account), Ledger and others. Switch the wallet to Testnet first. Some wallets
cannot report their network (Albedo, Lobstr). For every wallet, the app checks
the returned signature before sending. It must be from the connected account,
over the Testnet hash of the exact transaction you reviewed; otherwise nothing
is sent ([signCheck.ts](apps/web/src/app/signCheck.ts)).

```bash
npm test             # schema 26, verifier 9, mcp 10, web 15 tests
cargo test           # contract: 28 tests including golden hash vectors
npm run build        # production build of the web app
npm run lint && npm run typecheck
npm run e2e          # 28 offline Playwright tests (builds and previews the app)
npm run test:python  # reference solver: 3 tests
```

CI runs these in [.github/workflows/ci.yml](.github/workflows/ci.yml). The
workflow is in the repository; a run on GitHub has not been recorded yet.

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

## Status

### Done and checked in the repository

| Area | Evidence (run on 2026-12-16 unless noted) |
|---|---|
| Contract (invoice, vault, plan, settle, cancel, expire, dispute) | `cargo test`: 28 of 28 pass. No file under `contracts/` or the Cargo files has changed since the P0 build (075a1ba). Config got one new key, `live_url`, and no existing value changed |
| Hash vectors | Golden vectors in [golden.json](packages/schema/vectors/golden.json), checked by the TypeScript tests |
| Solver and planner | Schema tests: 26 pass, including a brute-force oracle on 300 random graphs and 200-case property tests for the planner |
| Verifier | 9 of 9 pass; `verify:offline` checks every committed bundle |
| Web app | 15 of 15 unit tests pass; lint and typecheck clean; production build with every chunk under 500 kB |
| Offline end-to-end | `npm run e2e`: 28 of 28 pass against the mocked RPC |
| MCP server | 10 of 10 pass. Stdio start and `tools/list` checked by hand. No live AI-client session |
| Guided demo, error map, landing page | Unit tests in `guide.test.ts`, `errors.test.ts`. Contract error codes match `contracts/flownet/src/errors.rs` |
| Pilot page | Candidate groups, four-week process, and a labelled estimate from a user's CSV. The contact form stays disabled until `VITE_PILOT_EMAIL` is set |
| Deployment | Vercel production is live at https://flownet-alpha.vercel.app (deployed 2026-12-16 from the local folder with the Vercel CLI). The GitHub Pages workflow is in the repository and has not been run |

### Partly done

| Item | What is missing |
|---|---|
| Testnet evidence | 7 runs of 6 scenarios, not the spec's 3 runs of 10. All with demo wallets |
| Wallet coverage | Only Hana was used for a trustline and a deposit, on 2026-12-16 ([record](evidence/manual/2026-12-16-hana-wallet.md)). Other wallets are wired through the kit but not tried |
| Planner page | Uses one liquidity value for every wallet. Per-wallet budgets are not built |
| Acceptance T03 | Unit-tested. Not run in a browser session |
| CI | Workflow written. No GitHub run recorded |

### Not done

| Item | Why |
|---|---|
| Scripted T06 and T20 | Not written. T06 is blocked in the app, not in a script. T20 needs a real RPC timeout, which has not been reproduced |
| `scripts/run-all.ts` | Not written. No multi-run automation exists |
| T22 | Not run. No entry was archived during testing |
| User interviews | 0 conducted. See [docs/interviews.md](docs/interviews.md). TODO (human) |
| Market evidence | Desk research only, with sources and limits in [docs/market.md](docs/market.md) |
| CSV presets for QuickBooks, Xero and MISA | Not built |
| Formatting and stricter typing | Prettier not added. Strict TypeScript for `schema`, `verifier` and `mcp` not added |

## Built during the hackathon

Commits on `master`, in order. `fe3dd1f` is the starter material supplied for
the hackathon; its origin is TODO (human).

| Commit | What |
|---|---|
| fe3dd1f | Starter materials and first landing page |
| 075a1ba | P0 build: contract, app, verifier, evidence |
| 1ea04a3 | Stellar Wallets Kit for any Stellar wallet |
| 0e420fb | Trustline button, Hana wallet record, fewer app labels |
| a3ff677 | Static deploy config |
| b0d9495, cfaf198 | Guided demo checklist and contract error-map test |
| fc8dced | Offline Playwright suite |
| 8008c77, 25b40b2 | One solver in `packages/schema`; vendor chunks under 500 kB |
| f61232e | CI, offline evidence check, SECURITY and CONTRIBUTING |
| 6008d40, 57f7a65 | Group planner and `/planner` page |
| b93041b | MCP server |
| f87e697 | `/pilot` page |
| 59835d8 | Market notes and interview protocol |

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
- **Not audited.** Do not describe this project as audited.

More detail: [docs/architecture.md](docs/architecture.md),
[docs/deploy.md](docs/deploy.md), [docs/limitations.md](docs/limitations.md),
[docs/mcp.md](docs/mcp.md), [SECURITY.md](SECURITY.md).

FlowNet is not affiliated with, sponsored or endorsed by the Stellar Development Foundation.
