#!/usr/bin/env node
/**
 * FlowNet independent verifier.
 *
 *   node packages/verifier/src/cli.ts <bundle-dir | ui-bundle.json> [--offline] [--rpc URL] [--write] [--json]
 *
 * A .json file in the flownet-ui-bundle/1 format (exported from the web app) is read as one bundle.
 *
 * Exit codes: 0 = verified within the requested scope, 1 = data mismatch,
 * 2 = not enough evidence (missing files, archived history, unsettled plan).
 * Offline mode can only ever say VERIFIED_LOCAL.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { toJson } from '@flownet/schema'

import { bundleFrom, type Bundle } from './checks.ts'
import { entriesFromUiBundle, isUiBundleText } from './uiBundle.ts'
import { verifyBundle, type Verdict } from './verdict.ts'

export { verifyBundle, type Verdict }

const isFile = (p: string) => existsSync(p) && statSync(p).isFile()

/** True for an evidence directory, or a web-exported UI bundle file. */
export function isBundleTarget(p: string): boolean {
  if (isFile(p)) return isUiBundleText(readFileSync(p, 'utf8'))
  return existsSync(path.join(p, 'manifest.json'))
}

export function loadBundle(target: string): Bundle {
  if (isFile(target)) return bundleFrom(path.basename(target), entriesFromUiBundle(readFileSync(target, 'utf8')))
  return bundleFrom(
    path.basename(target),
    readdirSync(target).map((f) => [f, new Uint8Array(readFileSync(path.join(target, f)))]),
  )
}

export async function verify(dir: string, opts: { offline?: boolean; rpcUrl?: string } = {}): Promise<Verdict> {
  return verifyBundle(loadBundle(dir), opts)
}

async function main() {
  const args = process.argv.slice(2)
  const dir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--rpc')
  if (!dir || !isBundleTarget(dir)) {
    console.error('usage: verify <bundle-dir | ui-bundle.json> [--offline] [--rpc URL] [--write] [--json]')
    process.exit(2)
  }
  const rpcIdx = args.indexOf('--rpc')
  const target = path.resolve(dir)
  const v = await verify(target, { offline: args.includes('--offline'), rpcUrl: rpcIdx >= 0 ? args[rpcIdx + 1] : undefined })
  if (args.includes('--write') && isFile(target)) {
    console.error('--write needs a bundle directory; a bundle file is read but not changed.')
  } else if (args.includes('--write')) {
    writeFileSync(
      path.join(target, 'verification.json'),
      toJson({ verifier: '@flownet/verifier 0.1.0', checked_at_utc: new Date().toISOString(), ...v }) + '\n',
    )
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
