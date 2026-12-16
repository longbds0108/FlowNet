#!/usr/bin/env node
/**
 * FlowNet independent verifier.
 *
 *   node packages/verifier/src/cli.ts <bundle-dir> [--offline] [--rpc URL] [--write] [--json]
 *
 * Exit codes: 0 = verified within the requested scope, 1 = data mismatch,
 * 2 = not enough evidence (missing files, archived history, unsettled plan).
 * Offline mode can only ever say VERIFIED_LOCAL.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { toJson } from '@flownet/schema'

import { bundleFrom, type Bundle } from './checks.ts'
import { verifyBundle, type Verdict } from './verdict.ts'

export { verifyBundle, type Verdict }

export function loadBundle(dir: string): Bundle {
  return bundleFrom(path.basename(dir), readdirSync(dir).map((f) => [f, new Uint8Array(readFileSync(path.join(dir, f)))]))
}

export async function verify(dir: string, opts: { offline?: boolean; rpcUrl?: string } = {}): Promise<Verdict> {
  return verifyBundle(loadBundle(dir), opts)
}

async function main() {
  const args = process.argv.slice(2)
  const dir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--rpc')
  if (!dir || !existsSync(path.join(dir, 'manifest.json'))) {
    console.error('usage: verify <bundle-dir> [--offline] [--rpc URL] [--write] [--json]')
    process.exit(2)
  }
  const rpcIdx = args.indexOf('--rpc')
  const v = await verify(path.resolve(dir), { offline: args.includes('--offline'), rpcUrl: rpcIdx >= 0 ? args[rpcIdx + 1] : undefined })
  if (args.includes('--write')) {
    writeFileSync(path.join(dir, 'verification.json'), toJson({ verifier: '@flownet/verifier 0.1.0', checked_at_utc: new Date().toISOString(), ...v }) + '\n')
  }
  if (args.includes('--json')) {
    console.log(toJson(v))
  } else {
    for (const c of v.checks) console.log(`${c.status.padEnd(9)} ${c.source.padEnd(6)} ${c.id.padEnd(18)} ${c.detail}`)
    console.log(`\n${v.label}${v.flags.length ? ' · ' + v.flags.join(' · ') : ''} (exit ${v.exit})`)
  }
  process.exit(v.exit)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(2)
  })
}
