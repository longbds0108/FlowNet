# Contributing

Thanks for looking at FlowNet. It is a testnet prototype; read [SECURITY.md](SECURITY.md) first.

## Setup

Requirements are listed in [AGENTS.md](AGENTS.md). In short: Node 22.18 or later, Python 3.12 or later,
and for the contract Rust with the `wasm32v1-none` target.

```bash
npm ci
npm run dev        # http://localhost:5173
```

## Before you open a pull request

Every check below must pass locally:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:python
npm run verify:offline
npm run e2e        # Playwright, mocked Testnet RPC, no network needed
cargo test         # contract tests, including golden hash vectors
```

## Rules that protect the project

- **Do not change the contract** without also regenerating the golden vectors
  (`packages/schema/vectors/golden.json`) and redeploying. Changing the hash format
  (`FN/INV/1`, `FN/PLAN/1`, `FN/RCPT/1`) breaks every existing evidence bundle.
- **Do not commit secrets**: no secret keys, keystore files, `.env` files, or wallet
  exports. The repository's `.gitignore` covers the common cases; check `git status` before committing.
- **No Mainnet.** Changes must keep the app on Testnet (`config/testnet.json`).
- **Do not describe the project as audited.**
- **Do not invent results.** A test that has not been run is `NOT_RUN`. A Testnet
  result exists only when it comes from a committed evidence bundle.

## Commits

Keep commits small, one purpose each, with a message that says what changed and why.
Pull requests should explain the user-visible effect and which checks were run.
