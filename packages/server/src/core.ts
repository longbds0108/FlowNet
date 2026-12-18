/**
 * Shared pieces of the Testnet helper functions (faucet, demo counterparty,
 * snapshot): deployment config, the Testnet guard, keys from the environment,
 * rate limits, the audit log and small HTTP helpers.
 *
 * Secrets are read from environment variables only, checked against the public
 * key in config/testnet.json, and never logged, returned or written anywhere.
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

import { Keypair, StrKey, TransactionBuilder } from '@stellar/stellar-sdk'
import { server, TESTNET_PASSPHRASE, type ChainConfig, type Signer } from '@flownet/schema'

import deployment from '../../../config/testnet.json' with { type: 'json' }

export const DEPLOYMENT = deployment

export const CHAIN: ChainConfig = {
  rpcUrl: deployment.rpc_url,
  networkPassphrase: deployment.network_passphrase,
  contractId: deployment.flownet_contract_id,
}

export const SAC_CHAIN: ChainConfig = { ...CHAIN, contractId: deployment.expected_sac_id }

export type Env = Record<string, string | undefined>

// ---------------------------------------------------------------- Testnet guard

export class NotTestnet extends Error {}

/**
 * Hard stop for anything that signs: the configured passphrase must be the
 * Testnet one, and the RPC must say the same. Checked before every signed send.
 */
export async function assertTestnet(cfg: ChainConfig = CHAIN, ask: () => Promise<string> = async () => (await server(cfg).getNetwork()).passphrase) {
  if (cfg.networkPassphrase !== TESTNET_PASSPHRASE) throw new NotTestnet(`configured network is not Testnet: ${cfg.networkPassphrase}`)
  const live = await ask()
  if (live !== TESTNET_PASSPHRASE) throw new NotTestnet(`RPC reports another network: ${live}`)
}

// ---------------------------------------------------------------- keys

export interface ServerActor {
  name: string
  address: string
  sign: Signer
}

/**
 * A signer from an environment variable. Returns null when the variable is
 * unset. Throws when the key does not belong to the expected public address,
 * so a wrong or Mainnet key is never used. The secret never leaves this closure.
 */
export function actorFromEnv(env: Env, variable: string, name: string, expected: string): ServerActor | null {
  const secret = env[variable]?.trim()
  if (!secret) return null
  if (!StrKey.isValidEd25519SecretSeed(secret)) throw new Error(`${variable} is not a Stellar secret key`)
  const kp = Keypair.fromSecret(secret)
  if (kp.publicKey() !== expected) throw new Error(`${variable} belongs to ${kp.publicKey()}, expected ${expected} from config/testnet.json`)
  return {
    name,
    address: kp.publicKey(),
    sign: async (envelope, passphrase) => {
      if (passphrase !== TESTNET_PASSPHRASE) throw new NotTestnet('refusing to sign for a network other than Testnet')
      const tx = TransactionBuilder.fromXDR(envelope, passphrase)
      tx.sign(kp)
      return tx.toXDR()
    },
  }
}

export const flag = (env: Env, name: string, fallback: boolean) => {
  const v = env[name]?.trim().toLowerCase()
  if (v === undefined || v === '') return fallback
  return v === '1' || v === 'true' || v === 'on' || v === 'yes'
}

// ---------------------------------------------------------------- rate limits

export interface RateStore {
  /** Takes the slot `key` for `ttlSec` seconds. ok=false and the seconds left when it is already taken. */
  take(key: string, ttlSec: number): Promise<{ ok: boolean; retryAfter: number }>
  /** Appends to a capped list (newest first). */
  push(list: string, value: string, keep: number): Promise<void>
  list(list: string, count: number): Promise<string[]>
  readonly kind: 'memory' | 'upstash'
}

/** One process only: on Vercel each instance has its own copy, so the limit is per instance. */
export class MemoryStore implements RateStore {
  readonly kind = 'memory' as const
  private slots = new Map<string, number>()
  private lists = new Map<string, string[]>()
  private now: () => number
  constructor(now: () => number = () => Date.now()) {
    this.now = now
  }
  async take(key: string, ttlSec: number) {
    const t = this.now()
    const until = this.slots.get(key)
    if (until !== undefined && until > t) return { ok: false, retryAfter: Math.ceil((until - t) / 1000) }
    this.slots.set(key, t + ttlSec * 1000)
    return { ok: true, retryAfter: 0 }
  }
  async push(list: string, value: string, keep: number) {
    const l = this.lists.get(list) ?? []
    l.unshift(value)
    this.lists.set(list, l.slice(0, keep))
  }
  async list(list: string, count: number) {
    return (this.lists.get(list) ?? []).slice(0, count)
  }
}

/** Upstash Redis or Vercel KV over the REST API (same protocol). Shared by every instance. */
export class UpstashStore implements RateStore {
  readonly kind = 'upstash' as const
  private url: string
  private token: string
  private doFetch: typeof fetch
  constructor(url: string, token: string, doFetch: typeof fetch = fetch) {
    this.url = url
    this.token = token
    this.doFetch = doFetch
  }
  private async cmd(...args: (string | number)[]): Promise<unknown> {
    const r = await this.doFetch(this.url.replace(/\/$/, ''), {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    })
    if (!r.ok) throw new Error(`rate store: HTTP ${r.status}`)
    return ((await r.json()) as { result: unknown }).result
  }
  async take(key: string, ttlSec: number) {
    const set = await this.cmd('SET', key, '1', 'EX', ttlSec, 'NX')
    if (set === 'OK') return { ok: true, retryAfter: 0 }
    const ttl = Number(await this.cmd('TTL', key))
    return { ok: false, retryAfter: ttl > 0 ? ttl : ttlSec }
  }
  async push(list: string, value: string, keep: number) {
    await this.cmd('LPUSH', list, value)
    await this.cmd('LTRIM', list, 0, keep - 1)
  }
  async list(list: string, count: number) {
    return ((await this.cmd('LRANGE', list, 0, count - 1)) as string[]) ?? []
  }
}

let memory: MemoryStore | null = null

export function storeFromEnv(env: Env): RateStore {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN
  if (url && token) return new UpstashStore(url, token)
  memory ??= new MemoryStore()
  return memory
}

// ---------------------------------------------------------------- audit log

export interface AuditEntry {
  at: string
  service: 'faucet' | 'counterparty'
  action: string
  actor?: string
  subject?: string
  invoice?: string
  plan?: string
  tx_hash?: string
  result: 'ok' | 'refused' | 'error'
  reason?: string
}

const AUDIT_LIST = 'flownet:audit'

/**
 * Records what a helper did: action, public addresses, hashes and the reason for
 * a refusal. Never a key, a signature or a request body. With FLOWNET_AUDIT_DIR
 * set (local runs), each entry is also appended to <dir>/<date>.jsonl.
 */
export async function audit(env: Env, store: RateStore, e: Omit<AuditEntry, 'at'>, now = new Date()) {
  const entry: AuditEntry = { at: now.toISOString(), ...e }
  const line = JSON.stringify(entry)
  await store.push(AUDIT_LIST, line, 200).catch(() => {})
  const dir = env.FLOWNET_AUDIT_DIR
  if (dir) {
    mkdirSync(dir, { recursive: true })
    appendFileSync(path.join(dir, `${entry.at.slice(0, 10)}.jsonl`), `${line}\n`)
  }
  return entry
}

export async function auditTail(store: RateStore, count = 50): Promise<AuditEntry[]> {
  const raw = await store.list(AUDIT_LIST, count)
  return raw.flatMap((r) => {
    try {
      return [JSON.parse(r) as AuditEntry]
    } catch {
      return []
    }
  })
}

// ---------------------------------------------------------------- HTTP

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
    },
  )
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return fwd || req.headers.get('x-real-ip') || 'unknown'
}

export async function readJson<T>(req: Request, maxBytes = 64 * 1024): Promise<T> {
  const text = await req.text()
  if (text.length > maxBytes) throw new HttpProblem(413, 'Request body is too large.')
  try {
    return JSON.parse(text || '{}') as T
  } catch {
    throw new HttpProblem(400, 'Request body is not valid JSON.')
  }
}

export class HttpProblem extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const isAccount = (a: unknown): a is string => typeof a === 'string' && StrKey.isValidEd25519PublicKey(a)

export type Handler = (req: Request) => Promise<Response>

/** Turns thrown problems into JSON answers. Unexpected errors keep their message only; no stack, no env. */
export function guarded(h: Handler): Handler {
  return async (req) => {
    try {
      return await h(req)
    } catch (e) {
      if (e instanceof HttpProblem) return json({ error: e.message }, e.status)
      if (e instanceof NotTestnet) return json({ error: e.message }, 503)
      return json({ error: e instanceof Error ? e.message : String(e) }, 500)
    }
  }
}
