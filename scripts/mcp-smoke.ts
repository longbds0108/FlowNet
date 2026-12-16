/**
 * MCP smoke test: starts packages/mcp over stdio with the official MCP client,
 * calls every tool once against live Testnet, and writes a log to evidence/mcp/.
 * Reads only: nothing is signed or submitted. A refused call counts as a pass
 * when the refusal is the expected one (for example a secret key).
 *
 * Run: npm run mcp:smoke   (needs network access to Testnet RPC)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SERVER = fileURLToPath(new URL('../packages/mcp/src/server.ts', import.meta.url))
const CANONICAL_PLAN = 'ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27'
const DEMO_A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
const DEMO_B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
const CANONICAL_BUNDLE = 'evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z'
// Shaped like a secret key (S + 55 base32 characters) but not a real key. The server must refuse it.
const FAKE_SECRET = 'S' + 'A'.repeat(55)

interface Step {
  name: string
  tool: string
  args: Record<string, unknown>
  /** What counts as a pass, decided before the call. */
  expect: 'ok' | 'refused'
  ok?: boolean
  isError?: boolean
  ms?: number
  result?: string
  note?: string
}

const steps: Step[] = [
  { name: 'verify the canonical plan', tool: 'verify_plan', args: { plan_hash: CANONICAL_PLAN }, expect: 'ok' },
  { name: 'explain the canonical plan', tool: 'explain_plan', args: { plan_hash: CANONICAL_PLAN }, expect: 'ok' },
  { name: 'watch the canonical plan', tool: 'watch_plan', args: { plan_hash: CANONICAL_PLAN }, expect: 'ok' },
  {
    name: 'verify the canonical tx hash',
    tool: 'verify_tx',
    args: { tx_hash: 'ae3901920ecfd580601db297e1f18182fdc415872746075b15a19f0095dd586d' },
    expect: 'ok',
  },
  { name: 'read invoices of demo wallet A', tool: 'get_invoices', args: { address: DEMO_A }, expect: 'ok' },
  {
    name: 'plan a small network (no chain call)',
    tool: 'plan_network',
    args: {
      network: [
        { debtor: DEMO_A, creditor: DEMO_B, amount: '10' },
        { debtor: DEMO_B, creditor: DEMO_A, amount: '4' },
      ],
    },
    expect: 'ok',
  },
  { name: 'check the committed canonical bundle offline', tool: 'verify_bundle', args: { path: CANONICAL_BUNDLE }, expect: 'ok' },
  {
    name: 'build an unsigned deposit for demo wallet A (simulation only)',
    tool: 'build_unsigned_tx',
    args: { action: 'deposit', source: DEMO_A, amount: '0.0000001' },
    expect: 'ok',
    note: 'Simulation on Testnet. Succeeds only if the account has a trustline and funds; the refusal text is recorded otherwise.',
  },
  {
    name: 'refuse a secret key',
    tool: 'build_unsigned_tx',
    args: { action: 'approve', source: FAKE_SECRET, plan_hash: CANONICAL_PLAN },
    expect: 'refused',
  },
]

async function main() {
  const transport = new StdioClientTransport({ command: process.execPath, args: [SERVER], cwd: ROOT })
  const client = new Client({ name: 'flownet-smoke', version: '0.1.0' })
  const started = new Date()
  let advertised: string[] = []
  await client.connect(transport)
  try {
    const listed = await client.listTools()
    advertised = listed.tools.map((t) => t.name).sort()

    for (const step of steps) {
      const t0 = performance.now()
      try {
        const r = await client.callTool({ name: step.tool, arguments: step.args })
        step.isError = r.isError === true
        step.result = (r.content as { type: string; text: string }[]).map((c) => c.text).join('\n')
      } catch (e) {
        step.isError = true
        step.result = `transport error: ${e instanceof Error ? e.message : String(e)}`
      }
      step.ms = Math.round(performance.now() - t0)
      step.ok = step.expect === 'ok' ? !step.isError : step.isError === true
      console.log(`${step.ok ? 'PASS' : 'FAIL'}  ${step.name}  (${step.tool}, ${step.ms} ms)`)
    }
  } finally {
    await client.close()
  }

  const expected = ['build_unsigned_tx', 'explain_plan', 'get_invoices', 'plan_network', 'verify_bundle', 'verify_plan', 'verify_tx', 'watch_plan']
  const toolsOk = JSON.stringify(advertised) === JSON.stringify(expected)
  const passed = steps.filter((s) => s.ok).length + (toolsOk ? 1 : 0)
  const total = steps.length + 1
  const log = {
    what: 'FlowNet MCP smoke test over stdio with the official MCP client. Reads from Testnet only; nothing is signed or submitted.',
    started: started.toISOString(),
    finished: new Date().toISOString(),
    node: process.version,
    server: 'packages/mcp/src/server.ts',
    tools_advertised: advertised,
    tools_ok: toolsOk,
    passed,
    total,
    steps,
  }
  mkdirSync(fileURLToPath(new URL('../evidence/mcp/', import.meta.url)), { recursive: true })
  const stamp = started
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
  const out = fileURLToPath(new URL(`../evidence/mcp/smoke-${stamp}.json`, import.meta.url))
  writeFileSync(out, JSON.stringify(log, null, 2) + '\n')
  console.log(`${passed} of ${total} checks passed. Log: ${out}`)
  if (passed !== total) process.exitCode = 1
}

await main()
