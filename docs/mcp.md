# FlowNet MCP server

`packages/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server
that lets an AI agent read FlowNet, plan a network, check settlements and prepare
unsigned transactions. It is a local stdio process.

**It holds no keys and signs nothing.** It refuses secret keys (`S…`) and seed
phrases. Every transaction it builds is returned as an unsigned envelope for the
user to sign in their own wallet. It never submits anything.

## Tools

| Tool | Input | What it does | Writes? |
|---|---|---|---|
| `get_invoices` | `address` (G…) | Invoices where the wallet is creditor or debtor, read from the Testnet contract | no |
| `plan_network` | `csv` or `network`, optional `liquidityPerWallet` | Cuts a network into ordered plans that each fit one contract call (4 wallets, 6 lines, 3 receivers). Planning only; the greedy plan is not proven optimal | no |
| `explain_plan` | `plan_hash` | A plan on Testnet in plain sentences: who pays, who receives, which invoices shrink, who has approved and who is waiting. Includes the live review link | no |
| `watch_plan` | `plan_hash` | Snapshot of a plan: status, approvals so far, who is still waiting, deadline and next step. Call again later to follow it | no |
| `build_unsigned_tx` | `action`, `source` (G…), and `plan_hash` / `invoice_id` / `amount` | Simulates one FlowNet call and returns the UNSIGNED XDR plus a review link for plan actions. Actions: `approve`, `settle`, `cancel`, `expire`, `deposit`, `withdraw`, `accept_invoice`, `reject_invoice` | builds only |
| `verify_plan` | `plan_hash` | Reads a plan and checks that its stored fields recompute to the hash | no |
| `verify_tx` | `tx_hash` | Testnet status of a transaction and the evidence bundle that contains it | no |
| `verify_bundle` | `path` under `evidence/` | Offline check of a bundle: hashes, arithmetic, optimality | no |

Every tool returns JSON, or an error message the agent can show. A failure never
returns a stack trace.

### Agent proposes, a person signs

The agent never signs. The usual flow:

1. `plan_network` cuts the network into plans.
2. A person proposes each plan in the live app, where every wallet reviews it.
3. `build_unsigned_tx` returns an unsigned envelope and a review link,
   `https://flownet-alpha.vercel.app/plan/<hash>?review=1`. The page explains
   what the plan does and asks the reader to approve from their own wallet.
4. `watch_plan` and `explain_plan` follow the plan on Testnet until it settles.

## Run it

Needs Node 22.18 or later (it runs the TypeScript sources directly). From the repository root:

```bash
npm ci
npm run mcp           # starts the stdio server (waits for a client)
npm test -w packages/mcp
```

Use an absolute path for the server in any client config:

```json
{
  "mcpServers": {
    "flownet": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/FlowNet/packages/mcp/src/server.ts"]
    }
  }
}
```

Put it in Claude Desktop's `claude_desktop_config.json` or in Cursor's MCP settings,
then restart the client.

## What was checked

| Check | Status | How |
|---|---|---|
| Tool logic (secret refusal, planning, offline bundle check, build guards, review link) | PASS | `npm test -w packages/mcp` |
| Server advertises the eight tools; errors come back as `isError` | PASS | in-memory MCP client in `server.test.ts` |
| Official MCP client over stdio calls every tool against live Testnet | PASS, 10 of 10 | `npm run mcp:smoke`; log in `evidence/mcp/smoke-*.json` |
| A real desktop client (Claude Desktop or Cursor) connects and calls the tools | NOT_RUN | `TODO (human)`: install the client, add the config above, save the log to `evidence/mcp/` |
| A conversation with a live Testnet wallet, using `build_unsigned_tx` and signing in the wallet | NOT_RUN | `TODO (human)`: needs a wallet owner to sign |
| Type-checking `packages/mcp` with strict `tsc` | see `tsconfig.tools.json` and `docs/status.json` | the project does not yet pass strict mode for `server.ts` |

Example conversation: **NOT_RUN.** No transcript is included because none was recorded.
