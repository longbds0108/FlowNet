/**
 * Endpoint table for the Vercel functions and the local dev server.
 * Each Vercel function is bundled from `nodeHandler(<name>)`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'

import { actorFromEnv, auditTail, DEPLOYMENT, flag, guarded, json, storeFromEnv, type Env, type Handler } from './core.ts'
import { counterpartyHandler, liveCounterpartyDeps } from './counterparty.ts'
import { faucetHandler, liveFaucetDeps } from './faucet.ts'

export type RouteName = 'faucet' | 'counterparty' | 'audit' | 'health'

export function issuerFromEnv(env: Env) {
  return actorFromEnv(env, 'FLOWNET_ISSUER_SECRET', 'FUSD issuer', DEPLOYMENT.asset.issuer)
}

export function botsFromEnv(env: Env) {
  return {
    B: actorFromEnv(env, 'FLOWNET_DEMO_B_SECRET', 'B', DEPLOYMENT.demo_wallets.B),
    C: actorFromEnv(env, 'FLOWNET_DEMO_C_SECRET', 'C', DEPLOYMENT.demo_wallets.C),
  }
}

export function route(name: RouteName, env: Env = process.env): Handler {
  const store = storeFromEnv(env)
  switch (name) {
    case 'faucet':
      return guarded(async (req) => faucetHandler(liveFaucetDeps(env, store, issuerFromEnv(env)))(req))
    case 'counterparty':
      return guarded(async (req) => counterpartyHandler(liveCounterpartyDeps(env, store, botsFromEnv(env), issuerFromEnv(env)))(req))
    case 'audit':
      return guarded(async () => json({ store: store.kind, entries: await auditTail(store, 50) }))
    case 'health':
      // Which helpers are switched on. Says whether a key is set, never the key.
      return guarded(async () =>
        json({
          network: 'testnet',
          faucet: { enabled: flag(env, 'FAUCET_ENABLED', true), issuer_key: Boolean(env.FLOWNET_ISSUER_SECRET?.trim()) },
          counterparty: {
            enabled: flag(env, 'COUNTERPARTY_ENABLED', true),
            b_key: Boolean(env.FLOWNET_DEMO_B_SECRET?.trim()),
            c_key: Boolean(env.FLOWNET_DEMO_C_SECRET?.trim()),
            b: DEPLOYMENT.demo_wallets.B,
            c: DEPLOYMENT.demo_wallets.C,
          },
          rate_store: store.kind,
        }),
      )
  }
}

export const ROUTES: RouteName[] = ['faucet', 'counterparty', 'audit', 'health']

/** Node (req, res) adapter for Vercel's Node.js launcher and the Vite dev server. */
export function toNode(h: Handler) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
    const method = req.method ?? 'GET'
    const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
    })
    const r = await h(request)
    res.statusCode = r.status
    r.headers.forEach((v, k) => res.setHeader(k, v))
    res.end(Buffer.from(await r.arrayBuffer()))
  }
}

export function nodeHandler(name: RouteName) {
  return toNode(route(name))
}
