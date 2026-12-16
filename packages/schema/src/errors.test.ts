import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { CONTRACT_ERRORS, contractErrorFrom } from './errors.ts'
import { SimulationFailed } from './rpc.ts'

// The contract is read only: this test parses its error enum and checks that
// every code has a user-facing message with the same name.
const ERRORS_RS = fileURLToPath(new URL('../../../contracts/flownet/src/errors.rs', import.meta.url))

function contractCodes(): Map<number, string> {
  const src = readFileSync(ERRORS_RS, 'utf8')
  const out = new Map<number, string>()
  for (const m of src.matchAll(/^\s+([A-Za-z]+)\s*=\s*(\d+),/gm)) out.set(Number(m[2]), m[1])
  return out
}

test('every contract error code has a message with the same name', () => {
  const codes = contractCodes()
  assert.ok(codes.size >= 28, `expected at least 28 codes, found ${codes.size}`)
  for (const [code, name] of codes) {
    assert.ok(CONTRACT_ERRORS[code], `missing message for #${code} ${name}`)
    assert.equal(CONTRACT_ERRORS[code].name, name, `name mismatch for #${code}`)
  }
})

test('no message exists for a code the contract does not define', () => {
  const codes = contractCodes()
  for (const code of Object.keys(CONTRACT_ERRORS).map(Number)) {
    assert.ok(codes.has(code), `CONTRACT_ERRORS has #${code} but errors.rs does not`)
  }
})

test('simulation errors are turned into the readable message', () => {
  const err = new SimulationFailed('HostError: Error(Contract, #130)\n\nEvent log')
  assert.equal(err.code, 130)
  assert.match(err.message, /^InsufficientAvailable \(#130\): /)
  assert.equal(contractErrorFrom('no code here'), null)
})
