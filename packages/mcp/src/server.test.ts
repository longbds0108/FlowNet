import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { createServer } from './server.ts'

const EXPECTED = ['build_unsigned_tx', 'explain_plan', 'get_invoices', 'plan_network', 'verify_bundle', 'verify_plan', 'verify_tx', 'watch_plan']

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const server = createServer()
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return { client, close: () => client.close() }
}

test('the server advertises the eight tools from the plan', async () => {
  const { client, close } = await connect()
  try {
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((t) => t.name).sort(), EXPECTED)
    for (const t of tools) assert.ok(t.description && t.description.length > 20, `${t.name} has a description`)
  } finally {
    await close()
  }
})

test('a tool call returns the result as text, and an error as isError without a stack trace', async () => {
  const { client, close } = await connect()
  try {
    const ok = await client.callTool({ name: 'verify_bundle', arguments: { path: 'evidence/2026-12-15-p30-L6265094/zero-20261215T154604Z' } })
    assert.notEqual(ok.isError, true)
    assert.match(JSON.stringify(ok.content), /VERIFIED_LOCAL/)

    const bad = await client.callTool({ name: 'build_unsigned_tx', arguments: { action: 'approve', source: 'S' + 'A'.repeat(55), plan_hash: 'ab'.repeat(32) } })
    assert.equal(bad.isError, true)
    assert.match(JSON.stringify(bad.content), /never accepts secret keys/)
    assert.doesNotMatch(JSON.stringify(bad.content), /at .*\.ts:\d+/)
  } finally {
    await close()
  }
})
