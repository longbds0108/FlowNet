# Architecture

FlowNet is one Soroban contract, a browser app that talks to Stellar directly,
and a set of offline tools that check the result.

```mermaid
flowchart LR
  W[Stellar wallet<br/>via Stellar Wallets Kit] -- signs review hash --> APP
  APP[Browser app<br/>apps/web] -- simulate / send --> RPC[Stellar Testnet RPC]
  APP -- balances and trustlines --> HZN[Horizon]
  RPC --> C[FlowNet contract<br/>CBB7QS…QUZ]
  C -- token transfers --> T[Token SAC<br/>FUSD, simulated]
  APP -. getEvents + views .-> RPC
  DEMO[scripts/run-demo.ts<br/>demo wallets A–E] -- same RPC path --> RPC
  DEMO --> EV[Evidence bundle]
  EV --> V[packages/verifier<br/>offline or RPC]
  IDX[workers/indexer] -- getEvents + cursor --> RPC
  IDX -. reconcile with get_vault and get_liability .-> C
  MCP[packages/mcp<br/>AI agent tools] -- reads, checks, unsigned XDR only --> RPC
  RPC_CLIENT[packages/schema rpc.ts<br/>readRpc: fallbacks, retries with jitter<br/>submit: sends once, never resends] -.-> RPC
  APP --> RPC_CLIENT
  MCP --> RPC_CLIENT
  PLAN[planner.ts + milp.ts<br/>greedy or MILP-assisted member choice] -- every candidate solved exactly --> SOLV[solver.ts<br/>bigint, exact]
  APP --> PLAN
  MCP -- plan_network, explain_plan, watch_plan --> PLAN
```

Agent flow: an MCP client (Claude Desktop, Cursor) proposes a plan with `plan_network` and gives the person a review link (`/plan/<hash>?review=1`). Each wallet then reviews and signs in the web app. The agent never holds a key and never submits.

## Contract ([contracts/flownet](../contracts/flownet/src))

The contract has four modules and no admin key.

| Module | Entry points | Who must sign |
|---|---|---|
| invoice | `create_invoice`, `respond_invoice`, `void_pending`, `dispute` | creditor creates; only the stored debtor accepts/rejects; creditor voids while pending; either party disputes |
| vault | `deposit`, `withdraw` | the owner only |
| plan | `propose`, `approve`, `cancel`, `expire` | proposer must be a member; each member approves for itself; any member cancels; anyone expires at/after the deadline |
| settlement | `settle` | anyone, once the plan is Ready and before the deadline |

How a plan moves from approval to settlement:

1. **Approve:**
   - The contract re-reads every invoice in the plan.
   - It refuses with `InvoiceLocked` if another plan holds an invoice.
   - It locks exactly the member's positive net from its available balance.
2. **Last approval:** marks every invoice with the plan as its lock and moves the plan to Ready.
3. **Settle:**
   - Writes all invoice and vault changes.
   - Makes the token transfers.
   - Asserts that the contract balance is at least the total liability.

   If any transfer fails (T17), the whole call reverts.
4. **Cancel or expire:** releases every reservation.

Errors are numbered from 100 to 170 in [errors.rs](../contracts/flownet/src/errors.rs).
The web app maps each code to a hint in [errors.ts](../packages/schema/src/errors.ts).

## Canonical hashes

Each hash is SHA-256 over the XDR of an `ScVal` vector that starts with a domain tag:

| Hash | Domain tag | Inputs |
|---|---|---|
| Invoice ID | `FN/INV/1` | network_id, contract, creditor, debtor, ref_digest |
| Plan hash | `FN/PLAN/1` | network_id, contract, token, proposer, nonce, expires_at, lines sorted by invoice ID as `[invoice_id, expected_version, applied]` |
| Receipt digest | `FN/RCPT/1` | plan, settled_at, G, L, and one `[invoice_id, applied, remaining_after, version_after]` per line |

[golden.json](../packages/schema/vectors/golden.json) is written by the Rust tests.
[schema.test.ts](../packages/schema/src/schema.test.ts) asserts that TypeScript
produces the same bytes.

## Solver

- **Reference solver:** `solver.py` is the spec's reference. It uses Bellman–Ford negative-cycle cancelling with a hub node.
- **Python worker:** [services/solver/worker.py](../services/solver/worker.py) wraps it with JSON in and out. The scenario runner uses it.
- **TypeScript port:** [solver.ts](../packages/schema/src/solver.ts) is a bigint port used by the browser simulator and the planner. [solver.test.ts](../packages/schema/src/solver.test.ts) checks it against the Python worker on random graphs, and [solver.exhaustive.test.ts](../packages/schema/src/solver.exhaustive.test.ts) checks it against brute-force search on 300 random graphs.
- **Checking:** the verifier never calls the solver. It brute-forces the integer grid of small plans, which is enough because the constraint matrix is totally unimodular.

## Planner and MCP

- **Planner:** [planner.ts](../packages/schema/src/planner.ts) cuts a large network into plans that fit the contract limits (4 members, 6 lines, 3 receivers). Its default search is greedy: every group of up to four wallets around each seed, each solved exactly. The `search: 'milp'` option also asks a mixed-integer program ([milp.ts](../packages/schema/src/milp.ts), javascript-lp-solver) to propose the member set for the best-connected seeds. Every proposal is still solved exactly with bigint arithmetic, and the MILP is skipped when amounts are too large to scale. Results: [benchmark-planner.md](benchmark-planner.md). The `/planner` page uses both. Its proposals are sent only for live invoices, and only when the connected wallet is a member and each line's version is current.
- **Whole-network bound:** [bound.ts](../packages/schema/src/bound.ts) runs the exact solver once with no contract limits. It is an upper bound for the planner, not a plan.
- **RPC client:** [rpc.ts](../packages/schema/src/rpc.ts) reads from the primary RPC and falls back to the configured https endpoints, with retries and full jitter. A submission is sent once; if its result is unknown, the app looks the hash up and never resends.
- **MCP:** [packages/mcp](../packages/mcp) exposes read, plan, verify and unsigned-build tools to AI agents. It refuses secret-shaped keys, has no signing or submit code, and returns unsigned XDR only. See [mcp.md](mcp.md).

## Web app ([apps/web/src/app](../apps/web/src/app))

The app reads the chain directly, without its own database:

1. `getEvents` from the deployment ledger, with a cursor cached in `localStorage`, tells it which invoices and plans exist.
2. It then reads their current state by simulating the contract's `get_*` views.
3. If RPC fails, the last copy stays visible with its timestamp and every write button is disabled.

Every write goes through one review dialog ([tx.tsx](../apps/web/src/app/tx.tsx)):

1. **Simulate.** On error, the wallet is never opened.
2. **Review.** The user sees the network, contract, asset, method, summary, the plain-language statement (spec §8.1), the fee and the shortened XDR.
3. **Sign** in the wallet the user connected through Stellar Wallets Kit (loaded only when a wallet is used).
4. **Check the signature** ([signCheck.ts](../apps/web/src/app/signCheck.ts)): it must be the same transaction and signed by the connected account for Testnet. This catches wallets left on another network, including those that cannot report their network.
5. **Store the hash** before sending.
6. **Poll** for confirmation. After 60 s the dialog shows "unconfirmed", and the user can look the hash up again. It never resubmits on its own.

## What the spec planned and this build left out

The spec's API and PostgreSQL layer (§9.2 and §9.3) was not built:

- CSV parsing and validation run in the browser ([csv.ts](../packages/schema/src/csv.ts)).
- Off-chain references are labels stored only in the browser.
- Document files are hashed locally and never uploaded.
- The indexer in [workers/indexer](../workers/indexer) is a standalone tool. It keeps a JSON checkpoint instead of writing to PostgreSQL.
- Testnet helper functions only: `/api/faucet`, `/api/counterparty` (demo wallets B and C), `/api/audit` and `/api/health` run as Vercel functions ([serverless.md](serverless.md)). They hold demo keys in Vercel environment variables, never read or store user data, and the app works without them.
