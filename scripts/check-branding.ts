/**
 * Scans the built web app (apps/web/dist) for the word USDC outside the allowed
 * sentences. Exit 1 if anything is found. Run after `npm run build`.
 *
 *   node scripts/check-branding.ts
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ALLOWED_USDC_PHRASES, findStrayTerm } from '../packages/schema/src/branding.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'apps/web/dist')
const TEXT = /\.(html|js|css|json|txt|svg|md)$/

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* files(p)
    else if (TEXT.test(name)) yield p
  }
}

if (!existsSync(DIST)) {
  console.error(`check-branding: ${relative(ROOT, DIST)} not found. Run npm run build first.`)
  process.exit(2)
}

let stray = 0
let scanned = 0
for (const f of files(DIST)) {
  scanned++
  for (const hit of findStrayTerm(readFileSync(f, 'utf8'), 'USDC', ALLOWED_USDC_PHRASES)) {
    stray++
    console.error(`${relative(ROOT, f)}: "${hit.context.replace(/\s+/g, ' ')}"`)
  }
}
if (stray > 0) {
  console.error(`check-branding: ${stray} stray USDC mention(s). The test asset is FUSD.`)
  process.exit(1)
}
console.log(`check-branding: ok, ${scanned} file(s) scanned, no stray USDC`)
