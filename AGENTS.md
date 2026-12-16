# AGENTS.md

Instructions for AI coding agents working in this repository. Read
[README.md](README.md) first for what the project is and its honest status.

## Environment

- Node 22.18 or newer (tested on 24.18). npm workspaces.
- Python 3.12 or newer (reference solver tests).
- For the contract only: Rust 1.99 with the `wasm32v1-none` target, and Stellar CLI 30.
- Network: Stellar **Testnet** only. Never add Mainnet configuration.

## Setup, test, build, verify

```bash
npm ci                    # install from package-lock.json
npm run dev               # web app on http://localhost:5173
npm test                  # schema, verifier, mcp, web unit tests
npm run lint
npm run typecheck         # web app only; schema, verifier and mcp are not yet strict
npm run build             # production build of the web app
npm run e2e               # offline Playwright suite (builds and previews the app)
cargo test                # contract tests, 28 expected
npm run test:python       # reference solver, 3 expected
npm run verify:offline    # checks every evidence bundle, no network
npm run mcp               # MCP server on stdio
```

Stage check, run in full before any commit that changes code:

```bash
npm ci && npm test && npm run build && cargo test && python3 test_solver.py && npm run lint && npm run typecheck
```

`npm run e2e` is also expected to pass for changes to the web app.

## Repository layout

| Path | Purpose |
|---|---|
| `contracts/flownet` | Soroban contract (Rust). Frozen; see constraints |
| `packages/schema` | Shared TypeScript: amounts, hashes, codecs, solver, planner, CSV checks, RPC helpers |
| `packages/verifier` | Evidence bundle verifier (CLI and browser) |
| `packages/mcp` | MCP server. Reads, planning, verification, unsigned builds. Never signs or submits |
| `apps/web` | Landing page and Testnet app (Vite, React). `e2e/` holds Playwright tests |
| `scripts` | Testnet scenario runner and recovery tools. Demo keys come from the Stellar CLI keystore |
| `workers/indexer` | Event indexer |
| `services/solver` | JSON wrapper around `solver.py` |
| `evidence` | Committed Testnet evidence bundles and test logs |
| `config/testnet.json` | Public Testnet values. The app, scripts, indexer and verifier all read it |
| `docs` | Architecture, deployment, limitations, MCP, market notes, interview protocol |

## Constraints (do not break)

- **Contract:** do not change anything under `contracts/flownet/`, and do not
  change Cargo files. No redeploy and no WASM rebuild. `cargo test` must stay at 28 passing.
- **Config:** do not change existing values in `config/testnet.json`. Adding keys is allowed.
- **Wallets:** keep `apps/web/src/app/walletKit.ts` and `apps/web/src/app/signCheck.ts`
  and their tests unchanged. Do not add new wallet integrations, and do not add
  an in-browser signer.
- **Secrets:** no secret keys, seed phrases, salts, access tokens or `.env`
  files in the frontend, the API, the repository or evidence. Demo keys stay in
  the Stellar CLI keystore (`fn-*`). Never commit keystores or `.env` files.
- **Hash domains and vectors:** do not change `FN/INV/1`, `FN/PLAN/1`, `FN/RCPT/1`,
  `packages/schema/vectors/golden.json`, or the evidence bundle format. Existing
  evidence must still verify with `npm run verify:offline`.
- **Honesty:** never fabricate test results, transaction hashes, interviews,
  users or data. Mark anything not run as `NOT_RUN`, and mark human-only work as
  `TODO (human)`. Do not call the project audited. Do not show "Verified"
  before a verification has run. Do not use `href="#"`. Do not claim Stellar sponsorship.
- **Labels:** FUSD is a simulated test asset. Keep that label where it is shown
  for Testnet amounts.
- **Commits:** small, one purpose each. Do not push unless the user asks.
  Commit messages end with the Co-Authored-By line the user's environment gives.

## Conventions

- Amounts are bigint in code and decimal strings in JSON. 1 unit = 10⁻⁷.
- Solver: `packages/schema/src/solver.ts` is the single TypeScript solver. The web
  app imports it through the `@flownet/schema/solver` subpath to keep the
  landing bundle small.
- Web app chunks: `vite.config.ts` splits vendor code. Keep every chunk under 500 kB.
- The app has no backend. All reads go to Testnet RPC or Horizon; the browser
  processes CSV files locally.
- Planner and pilot pages must label their numbers as estimates or synthetic
  data where they are not from a real plan.
