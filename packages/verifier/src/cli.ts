#!/usr/bin/env node
/**
 * FlowNet independent verifier.
 *
 *   node packages/verifier/src/cli.ts <bundle-dir | ui-bundle.json> [--offline] [--rpc URL] [--archive [DIR]] [--write] [--json]
 *
 * --archive cross-checks transactions that have left the RPC window against the
 * committed event archive (default DIR: apps/web/public/archive). When every such
 * transaction is in the archive and the current contract state still matches the
 * bundle, the verdict is ARCHIVE_VERIFIED.
 *
 * A .json file in the flownet-ui-bundle/1 format (exported from the web app) is read as one bundle.
 *
 * Exit codes: 0 = verified within the requested scope, 1 = data mismatch,
 * 2 = not enough evidence (missing files, archived history, unsettled plan).
 * Offline mode can only ever say VERIFIED_LOCAL.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { toJson, type ArchiveManifest } from '@flownet/schema'

import { bundleFrom, type Bundle } from './checks.ts'
import { entriesFromUiBundle, isUiBundleText } from './uiBundle.ts'
import { verifyBundle, type Verdict, type VerifyOptions } from './verdict.ts'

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

export async function verify(dir: string, opts: VerifyOptions = {}): Promise<Verdict> {
  return verifyBundle(loadBundle(dir), opts)
}

export const DEFAULT_ARCHIVE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../apps/web/public/archive')

export function loadArchiveDir(dir: string): { text: string; manifest: ArchiveManifest } {
  return {
    text: readFileSync(path.join(dir, 'events.jsonl'), 'utf8'),
    manifest: JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as ArchiveManifest,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const archIdx = args.indexOf('--archive')
  const archiveArg =
    archIdx >= 0 && args[archIdx + 1] && !args[archIdx + 1].startsWith('--') && !isBundleTarget(args[archIdx + 1]) ? args[archIdx + 1] : undefined
  const dir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--rpc' && a !== archiveArg)
  if (!dir || !isBundleTarget(dir)) {
    console.error('usage: verify <bundle-dir | ui-bundle.json> [--offline] [--rpc URL] [--archive [DIR]] [--write] [--json]')
    process.exit(2)
  }
  const rpcIdx = args.indexOf('--rpc')
  const target = path.resolve(dir)
  const v = await verify(target, {
    offline: args.includes('--offline'),
    rpcUrl: rpcIdx >= 0 ? args[rpcIdx + 1] : undefined,
    archive: archIdx >= 0 ? loadArchiveDir(path.resolve(archiveArg ?? DEFAULT_ARCHIVE)) : undefined,
  })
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
