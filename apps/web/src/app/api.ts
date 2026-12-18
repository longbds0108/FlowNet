/**
 * Client for the optional serverless functions (/api/*, packages/server).
 * The read-only app works without them: GitHub Pages and a plain `vite build`
 * have no /api, and every caller must handle `unavailable`.
 */
import { withBase } from '../lib/base'

export type ApiResult<T> = { ok: true; body: T } | { ok: false; status: number; error: string; unavailable: boolean }

export async function api<T>(path: string, init?: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal }): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await fetch(withBase(`/api/${path}`), {
      method: init?.method ?? 'GET',
      headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init?.signal,
    })
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e), unavailable: true }
  }
  const type = res.headers.get('content-type') ?? ''
  // A static host answers /api/* with the SPA's index.html or a 404 page.
  if (!type.includes('application/json')) {
    return { ok: false, status: res.status, error: 'This deployment has no /api functions.', unavailable: true }
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || body === null) {
    return { ok: false, status: res.status, error: body?.error ?? `HTTP ${res.status}`, unavailable: res.status === 404 || res.status === 503 }
  }
  return { ok: true, body }
}

export type FaucetReply =
  | { status: 'funded_xlm'; friendbot_tx?: string; message: string }
  | { status: 'needs_trustline'; message: string }
  | { status: 'not_authorized'; message: string }
  | { status: 'enough'; balance: string; message: string }
  | { status: 'sent'; amount: string; tx_hash: string; explorer: string; message: string }
