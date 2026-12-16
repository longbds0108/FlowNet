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
| `suggest_plans` | `csv` or `network`, optional `liquidityPerWallet` | Cuts a network into ordered plans that each fit one contract call (4 wallets, 6 lines, 3 receivers). Planning only | no |
| `build_unsigned_tx` | `action`, `source` (G…), and `plan_hash` / `invoice_id` / `amount` | Simulates one FlowNet call and returns the unsigned XDR. Actions: `approve`, `settle`, `cancel`, `expire`, `deposit`, `withdraw`, `accept_invoice`, `reject_invoice` | builds only |
| `verify_plan` | `plan_hash` | Reads a plan and checks that its stored fields recompute to the hash | no |
| `verify_tx` | `tx_hash` | Testnet status of a transaction and the evidence bundle that contains it | no |
| `verify_bundle` | `path` under `evidence/` | Offline check of a bundle: hashes, arithmetic, optimality | no |

Every tool returns JSON, or an error message the agent can show. A failure never
returns a stack trace.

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
| Tool logic (secret refusal, planning, offline bundle check, build guards) | PASS | `npm test -w packages/mcp`: 10 tests |
| Server advertises six tools; errors come back as `isError` | PASS | in-memory MCP client in `server.test.ts` |
| Server starts over stdio and answers `initialize` and `tools/list` | PASS | run locally, `node packages/mcp/src/server.ts` with JSON-RPC on stdin |
| A real client (Claude Desktop or Cursor) connects and calls the tools | NOT_RUN | needs a human with the client installed |
| A conversation with a live Testnet wallet, using `get_invoices` and `build_unsigned_tx` | NOT_RUN | needs live Testnet state and a wallet owner to sign |
| Type-checking `packages/mcp` with `tsc` | NOT_RUN | `tsc` ran out of memory on the Stellar SDK types in this environment; tests run the TypeScript directly |

Example conversation: **NOT_RUN.** No transcript is included because none was recorded.
