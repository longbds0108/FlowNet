/**
 * POST /api/faucet { address } — test funds for one Testnet account.
 *
 *  1. No account yet: ask Friendbot for Testnet XLM.
 *  2. No FUSD trustline: say so. The user signs changeTrust in their own wallet.
 *  3. Trustline present: the FUSD test issuer tops the account up to 50 FUSD.
 *
 * Testnet only (passphrase checked against config and RPC before any signature).
 * One top-up per address and per IP each hour. Answers carry the tx hash.
 */
import { Asset, Operation } from '@stellar/stellar-sdk'
import { formatAmount, parseAmount, prepareClassic, submit, UNIT, type ChainConfig } from '@flownet/schema'

import {
  assertTestnet,
  audit,
  CHAIN,
  clientIp,
  DEPLOYMENT,
  flag,
  guarded,
  HttpProblem,
  isAccount,
  json,
  readJson,
  type Env,
  type Handler,
  type RateStore,
  type ServerActor,
} from './core.ts'

export const FAUCET_TARGET = 50n * UNIT
export const FAUCET_WINDOW_SEC = 3600

export interface AccountFacts {
  exists: boolean
  trustline: { balance: string; authorized: boolean } | null
}

export interface FaucetDeps {
  env: Env
  store: RateStore
  issuer: ServerActor | null
  account: (address: string) => Promise<AccountFacts>
  friendbot: (address: string) => Promise<string | null>
  /** Sends `amount` units of FUSD from the issuer; returns the transaction hash. */
  pay: (issuer: ServerActor, to: string, amount: bigint) => Promise<string>
  guard: () => Promise<void>
}

export type FaucetAnswer =
  | { status: 'funded_xlm'; next: 'trustline'; friendbot_tx: string | null; message: string }
  | { status: 'needs_trustline'; asset: { code: string; issuer: string }; message: string }
  | { status: 'not_authorized'; message: string }
  | { status: 'enough'; balance: string; message: string }
  | { status: 'sent'; amount: string; tx_hash: string; explorer: string; message: string }

export async function runFaucet(deps: FaucetDeps, address: string, ip: string): Promise<FaucetAnswer> {
  if (!flag(deps.env, 'FAUCET_ENABLED', true)) throw new HttpProblem(503, 'The faucet is switched off (FAUCET_ENABLED=false).')
  if (!isAccount(address)) throw new HttpProblem(400, 'address must be a Stellar account (G…).')
  await deps.guard()
  const code = DEPLOYMENT.asset.code

  const acct = await deps.account(address)
  if (!acct.exists) {
    const slot = await deps.store.take(`faucet:friendbot:ip:${ip}`, 600)
    if (!slot.ok) throw new HttpProblem(429, `Friendbot was asked from this network recently. Try again in ${slot.retryAfter} s.`)
    const hash = await deps.friendbot(address)
    await audit(deps.env, deps.store, { service: 'faucet', action: 'friendbot', subject: address, tx_hash: hash ?? undefined, result: 'ok' })
    return {
      status: 'funded_xlm',
      next: 'trustline',
      friendbot_tx: hash,
      message: `Friendbot sent Testnet XLM. Next: add a ${code} trustline from your wallet, then ask again.`,
    }
  }
  if (!acct.trustline) {
    return {
      status: 'needs_trustline',
      asset: { code, issuer: DEPLOYMENT.asset.issuer },
      message: `Add a ${code} trustline from your wallet (it reserves 0.5 XLM), then ask again.`,
    }
  }
  if (!acct.trustline.authorized) return { status: 'not_authorized', message: `The ${code} trustline is not authorised by the issuer.` }

  const balance = parseAmount(acct.trustline.balance, 'balance')
  if (balance >= FAUCET_TARGET) {
    return {
      status: 'enough',
      balance: formatAmount(balance),
      message: `This account already holds ${formatAmount(balance)} ${code}. The faucet tops up to 50.`,
    }
  }
  if (!deps.issuer) throw new HttpProblem(503, 'The faucet has no issuer key configured (FLOWNET_ISSUER_SECRET). See HUMAN_TASKS.md.')

  for (const key of [`faucet:addr:${address}`, `faucet:ip:${ip}`]) {
    const slot = await deps.store.take(key, FAUCET_WINDOW_SEC)
    if (!slot.ok) {
      await audit(deps.env, deps.store, { service: 'faucet', action: 'top_up', subject: address, result: 'refused', reason: 'rate limit' })
      throw new HttpProblem(429, `One top-up per address and per IP each hour. Try again in ${Math.ceil(slot.retryAfter / 60)} min.`)
    }
  }
  const amount = FAUCET_TARGET - balance
  const hash = await deps.pay(deps.issuer, address, amount)
  await audit(deps.env, deps.store, { service: 'faucet', action: 'top_up', actor: deps.issuer.address, subject: address, tx_hash: hash, result: 'ok' })
  return {
    status: 'sent',
    amount: formatAmount(amount),
    tx_hash: hash,
    explorer: `${DEPLOYMENT.explorer_url}/tx/${hash}`,
    message: `Sent ${formatAmount(amount)} ${code} (simulated test asset).`,
  }
}

// ---------------------------------------------------------------- real dependencies

export async function horizonAccount(address: string, horizon = DEPLOYMENT.horizon_url): Promise<AccountFacts> {
  const r = await fetch(`${horizon}/accounts/${address}`)
  if (r.status === 404) return { exists: false, trustline: null }
  if (!r.ok) throw new Error(`Horizon: HTTP ${r.status}`)
  const a = (await r.json()) as { balances: { asset_code?: string; asset_issuer?: string; balance: string; is_authorized?: boolean }[] }
  const tl = a.balances.find((b) => b.asset_code === DEPLOYMENT.asset.code && b.asset_issuer === DEPLOYMENT.asset.issuer)
  return { exists: true, trustline: tl ? { balance: tl.balance, authorized: tl.is_authorized !== false } : null }
}

export async function friendbot(address: string): Promise<string | null> {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`)
  const body = (await r.json().catch(() => ({}))) as { hash?: string; detail?: string }
  if (!r.ok) throw new HttpProblem(502, `Friendbot: ${body.detail ?? `HTTP ${r.status}`}`)
  return body.hash ?? null
}

/** Serialises sends from one key inside an instance, so two requests never reuse a sequence number. */
const queues = new Map<string, Promise<unknown>>()
export function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  queues.set(key, next)
  return next
}

export async function payFusd(issuer: ServerActor, to: string, amount: bigint, cfg: ChainConfig = CHAIN): Promise<string> {
  return serial(issuer.address, async () => {
    const op = Operation.payment({ destination: to, asset: new Asset(DEPLOYMENT.asset.code, DEPLOYMENT.asset.issuer), amount: formatAmount(amount) })
    const p = await prepareClassic(cfg, issuer.address, op, 60)
    const res = await submit(cfg, p, issuer.sign, undefined, { budgetMs: 20_000 })
    if (res.status === 'FAILED') throw new Error(`payment failed on chain: ${res.hash}`)
    return res.hash
  })
}

export function faucetHandler(deps: FaucetDeps): Handler {
  return guarded(async (req) => {
    if (req.method !== 'POST') return json({ error: 'Use POST with {"address":"G…"}.' }, 405, { allow: 'POST' })
    const { address } = await readJson<{ address?: string }>(req)
    return json(await runFaucet(deps, String(address ?? ''), clientIp(req)))
  })
}

export function liveFaucetDeps(env: Env, store: RateStore, issuer: ServerActor | null): FaucetDeps {
  return { env, store, issuer, account: (a) => horizonAccount(a), friendbot, pay: (i, to, amt) => payFusd(i, to, amt), guard: () => assertTestnet() }
}
