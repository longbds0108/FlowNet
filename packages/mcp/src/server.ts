#!/usr/bin/env node
/**
 * FlowNet MCP server (stdio). Connect it to Claude Desktop, Cursor or any MCP
 * client; see docs/mcp.md. It holds no keys and signs nothing.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import * as t from './tools.ts'

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })

/** Every tool returns JSON, or an error message the agent can show the user. Never a stack trace. */
async function run<T>(fn: () => Promise<T>) {
  try {
    return text(await fn())
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { isError: true, content: [{ type: 'text' as const, text: message }] }
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'flownet', version: '0.1.0' })

  server.registerTool(
    'get_invoices',
    {
      description: 'List the FlowNet invoices (Stellar Testnet) where this public address is creditor or debtor. Read-only.',
      inputSchema: { address: z.string().describe('Public G… address') },
    },
    ({ address }) => run(() => t.getInvoices(address)),
  )

  server.registerTool(
    'plan_network',
    {
      description:
        'Cut an invoice network into ordered plans that each fit one contract call (4 wallets, 6 lines, 3 receivers). Give csv (same format as the web app) or network (a list). Planning only; nothing is sent. Propose each plan from the live app, where every wallet reviews and approves it.',
      inputSchema: {
        csv: z.string().optional().describe('CSV text: reference,debtor,creditor,amount,asset,due_at,partial_ok'),
        network: z
          .array(z.object({ id: z.string().optional(), debtor: z.string(), creditor: z.string(), amount: z.string() }))
          .optional()
          .describe('Invoices as a list; amount is decimal FUSD'),
        liquidityPerWallet: z.string().optional().describe('Vault liquidity each wallet may commit, decimal FUSD (default 0)'),
      },
    },
    (args) => run(async () => t.suggestPlans(args)),
  )

  server.registerTool(
    'build_unsigned_tx',
    {
      description:
        'Build and simulate one FlowNet call for a public source account and return the UNSIGNED envelope (XDR). The user must sign it in their own wallet. This tool never signs or submits, and refuses secret keys.',
      inputSchema: {
        action: z.enum(Object.keys(t.ACTIONS) as [t.ActionName, ...t.ActionName[]]),
        source: z.string().describe('Public G… address that will sign'),
        plan_hash: z.string().optional(),
        invoice_id: z.string().optional(),
        amount: z.string().optional().describe('Decimal FUSD'),
      },
    },
    ({ action, source, plan_hash, invoice_id, amount }) => run(() => t.buildUnsignedTx(action, { source, plan_hash, invoice_id, amount })),
  )

  server.registerTool(
    'verify_plan',
    {
      description: 'Read a settlement plan from Testnet by its hash and check that the stored fields recompute to that hash. Read-only.',
      inputSchema: { plan_hash: z.string().describe('64 hex characters') },
    },
    ({ plan_hash }) => run(() => t.verifyPlan(plan_hash)),
  )

  server.registerTool(
    'explain_plan',
    {
      description:
        'Explain a settlement plan on Testnet in plain sentences: who pays, who receives, which invoices shrink, who has approved and who is still waiting. Includes a review link for the live app. Read-only; nothing is signed.',
      inputSchema: { plan_hash: z.string().describe('64 hex characters') },
    },
    ({ plan_hash }) => run(() => t.explainPlan(plan_hash)),
  )

  server.registerTool(
    'watch_plan',
    {
      description:
        'Snapshot of a Testnet settlement plan: status, approvals so far, who is still waiting, the deadline and the next step. Call it again later to follow the plan. Read-only.',
      inputSchema: { plan_hash: z.string().describe('64 hex characters') },
    },
    ({ plan_hash }) => run(() => t.watchPlan(plan_hash)),
  )

  server.registerTool(
    'verify_tx',
    {
      description: 'Look up a Testnet transaction by hash and find the evidence bundle that contains it, if any. Read-only.',
      inputSchema: { tx_hash: z.string().describe('64 hex characters') },
    },
    ({ tx_hash }) => run(() => t.verifyTx(tx_hash)),
  )

  server.registerTool(
    'verify_bundle',
    {
      description: 'Check an evidence bundle folder in this repository offline: hashes, arithmetic and optimality. Read-only.',
      inputSchema: { path: z.string().describe('Folder under evidence/, relative to the repository root') },
    },
    ({ path }) => run(() => t.verifyBundle(path)),
  )

  return server
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const transport = new StdioServerTransport()
  await createServer().connect(transport)
}
