/**
 * Writes .vercel/output (Vercel Build Output API v3) for the live deployment:
 *   static/            the web app build (apps/web/dist)
 *   functions/api/*.func  one Node.js function per endpoint in packages/server
 *   config.json        static files first, then /api functions, then the SPA fallback
 *
 * Run after `npm run build`. Each function is one ESM bundle made with rolldown,
 * so the deployment does not depend on how Vercel compiles TypeScript.
 * No environment value is read or written here: keys are set in Vercel by a person.
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'rolldown'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, '.vercel/output')
const DIST = path.join(ROOT, 'apps/web/dist')
const ROUTES = path.join(ROOT, 'packages/server/src/routes.ts')

/** Endpoint name → seconds the function may run (signed sends wait for the ledger). */
export const FUNCTIONS: Record<string, number> = { faucet: 30, counterparty: 60, audit: 10, health: 10 }

if (!existsSync(path.join(DIST, 'index.html'))) throw new Error('apps/web/dist is missing: run `npm run build` first.')

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
cpSync(DIST, path.join(OUT, 'static'), { recursive: true })

const tmp = path.join(ROOT, 'node_modules/.cache/flownet-vercel')
mkdirSync(tmp, { recursive: true })

for (const [name, maxDuration] of Object.entries(FUNCTIONS)) {
  const entry = path.join(tmp, `${name}.ts`)
  writeFileSync(entry, `import { nodeHandler } from ${JSON.stringify(ROUTES)}\nexport default nodeHandler(${JSON.stringify(name)})\n`)
  const dir = path.join(OUT, 'functions/api', `${name}.func`)
  await build({
    input: entry,
    platform: 'node',
    logLevel: 'warn',
    output: {
      file: path.join(dir, 'index.mjs'),
      format: 'esm',
      codeSplitting: false,
      // CommonJS dependencies inside an ES module bundle still need `require` for Node built-ins.
      banner: "import { createRequire as __flownetRequire } from 'node:module'; const require = __flownetRequire(import.meta.url);",
    },
  })
  writeFileSync(
    path.join(dir, '.vc-config.json'),
    JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration }, null, 2),
  )
  console.log(`function /api/${name}`)
}

const config = {
  version: 3,
  routes: [
    { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { handle: 'filesystem' },
    // Explicit, in case functions are not part of the filesystem phase; dest to a function path is how framework adapters route.
    { src: `^/api/(${Object.keys(FUNCTIONS).join('|')})/?$`, dest: '/api/$1' },
    { src: '^/api/.*$', status: 404 },
    { src: '^/(.*)$', dest: '/index.html' },
  ],
}
writeFileSync(path.join(OUT, 'config.json'), JSON.stringify(config, null, 2))
console.log(`wrote ${path.relative(ROOT, OUT)}`)
