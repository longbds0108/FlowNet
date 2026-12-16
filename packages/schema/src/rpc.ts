/**
 * Transaction flow from spec §10, shared by scripts (local test keys) and the
 * web app (Freighter). The signer only ever sees an envelope that was
 * simulated and assembled first; nothing is changed after signing.
 */
import { BASE_FEE, Contract, rpc, TransactionBuilder, type Transaction, xdr } from '@stellar/stellar-sdk'

import { contractErrorFrom } from './errors.ts'
import { toHex } from './hashing.ts'
import { isPermanent, withRetry, withTimeout, type RetryOptions } from './retry.ts'

export interface ChainConfig {
  rpcUrl: string
  networkPassphrase: string
  contractId: string
  /** Extra endpoints for read-only calls only. Never used for sending. Empty by default. */
  fallbackRpcUrls?: string[]
}

export type Signer = (envelopeXdr: string, networkPassphrase: string) => Promise<string>

export class SimulationFailed extends Error {
  readonly code: number | null
  readonly raw: string
  constructor(raw: string) {
    const info = contractErrorFrom(raw)
    super(info ? `${info.name} (#${info.code}): ${info.hint}` : raw.split('\n')[0])
    this.name = 'SimulationFailed'
    this.code = info?.code ?? null
    this.raw = raw
  }
}

export interface Prepared {
  tx: Transaction
  hash: string
  minResourceFee: string
  fee: string
  /** Return value the simulation predicts (not a guarantee). */
  simulatedResult: xdr.ScVal | undefined
}

export interface Submitted {
  hash: string
  status: 'SUCCESS' | 'FAILED' | 'UNCONFIRMED'
  ledger: number | null
  createdAt: number | null
  feeCharged: string | null
  returnValue: xdr.ScVal | undefined
  envelopeXdr: string
  resultXdr: string | null
}

export function server(cfg: ChainConfig): rpc.Server {
  return new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith('http://') })
}

/** Preflight (spec §3.1 step 1): health, passphrase and protocol. */
export async function preflight(cfg: ChainConfig, expectedProtocol?: number) {
  const s = server(cfg)
  const [health, net, latest] = await Promise.all([s.getHealth(), s.getNetwork(), s.getLatestLedger()])
  const problems: string[] = []
  if (health.status !== 'healthy') problems.push(`RPC status ${health.status}`)
  if (net.passphrase !== cfg.networkPassphrase) problems.push(`passphrase mismatch: ${net.passphrase}`)
  if (expectedProtocol !== undefined && Number(net.protocolVersion) !== expectedProtocol) {
    problems.push(`protocol ${net.protocolVersion}, expected ${expectedProtocol}`)
  }
  return {
    ok: problems.length === 0,
    problems,
    protocolVersion: Number(net.protocolVersion),
    latestLedger: latest.sequence,
    oldestLedger: health.oldestLedger,
    retentionWindow: health.ledgerRetentionWindow,
  }
}

/** Build one invocation, simulate, and assemble. Throws before any wallet opens on error. */
export async function prepare(
  cfg: ChainConfig,
  source: string,
  method: string,
  args: xdr.ScVal[],
  timeoutSeconds = 120,
): Promise<Prepared> {
  const s = server(cfg)
  const account = await s.getAccount(source)
  const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: cfg.networkPassphrase })
    .addOperation(new Contract(cfg.contractId).call(method, ...args))
    .setTimeout(timeoutSeconds)
    .build()
  const sim = await s.simulateTransaction(tx)
  if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(sim.error)
  if (rpc.Api.isSimulationRestore(sim)) {
    throw new SimulationFailed('Archived state: restore the footprint first (spec §6.3), then simulate again.')
  }
  const assembled = rpc.assembleTransaction(tx, sim).build()
  return {
    tx: assembled,
    hash: toHex(assembled.hash()),
    minResourceFee: sim.minResourceFee,
    fee: assembled.fee,
    simulatedResult: sim.result?.retval,
  }
}

/**
 * Build a classic (non-contract) transaction, e.g. a trustline. Classic
 * operations are not simulated by RPC; the network checks them on submit.
 */
export async function prepareClassic(cfg: ChainConfig, source: string, operation: xdr.Operation, timeoutSeconds = 120): Promise<Prepared> {
  const account = await server(cfg).getAccount(source)
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: cfg.networkPassphrase })
    .addOperation(operation)
    .setTimeout(timeoutSeconds)
    .build()
  return { tx, hash: toHex(tx.hash()), minResourceFee: '0', fee: tx.fee, simulatedResult: undefined }
}

/**
 * Read-only RPC call: the primary endpoint first, with timeout and retries, then
 * each fallback in order. A permanent error (bad data, contract refusal) is
 * thrown at once and is never sent to another endpoint.
 */
export async function readRpc<T>(cfg: ChainConfig, op: (s: rpc.Server) => Promise<T>, opts: RetryOptions & { timeoutMs?: number } = {}): Promise<T> {
  const urls = [cfg.rpcUrl, ...(cfg.fallbackRpcUrls ?? [])]
  const timeoutMs = opts.timeoutMs ?? 10_000
  let last: unknown
  for (const url of urls) {
    try {
      return await withRetry(
        () => withTimeout(op(new rpc.Server(url, { allowHttp: url.startsWith('http://') })), timeoutMs, `RPC ${url}`),
        opts,
      )
    } catch (e) {
      if (isPermanent(e)) throw e
      last = e
    }
  }
  throw last
}

/** Read-only call: simulate and return the value. Never submits. */
export async function read(cfg: ChainConfig, source: string, method: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
  return readRpc(cfg, async (s) => {
    const account = await s.getAccount(source)
    const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: cfg.networkPassphrase })
      .addOperation(new Contract(cfg.contractId).call(method, ...args))
      .setTimeout(30)
      .build()
    const sim = await s.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(sim.error)
    if (!sim.result) throw new Error(`${method}: no result`)
    return sim.result.retval
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Poll getTransaction: 1, 2, 4 then at most 5 s; after 60 s report UNCONFIRMED
 * and let the caller keep looking the hash up. Never builds a new payment.
 */
export async function waitFor(cfg: ChainConfig, hash: string, envelopeXdr: string, budgetMs = 60_000): Promise<Submitted> {
  const s = server(cfg)
  const delays = [1000, 2000, 4000]
  let waited = 0
  for (let i = 0; waited < budgetMs; i++) {
    const d = delays[i] ?? 5000
    await sleep(d)
    waited += d
    const r = await s.getTransaction(hash)
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS || r.status === rpc.Api.GetTransactionStatus.FAILED) {
      return {
        hash,
        status: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? 'SUCCESS' : 'FAILED',
        ledger: r.ledger,
        createdAt: r.createdAt,
        feeCharged: r.resultXdr ? r.resultXdr.feeCharged.toString() : null,
        returnValue: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? r.returnValue : undefined,
        envelopeXdr,
        resultXdr: r.resultXdr ? r.resultXdr.toXDR('base64') : null,
      }
    }
  }
  return { hash, status: 'UNCONFIRMED', ledger: null, createdAt: null, feeCharged: null, returnValue: undefined, envelopeXdr, resultXdr: null }
}

/**
 * Sign and send a prepared envelope. `onHash` runs before sending so the
 * caller can persist the hash (spec §10.3).
 */
export async function submit(
  cfg: ChainConfig,
  prepared: Prepared,
  sign: Signer,
  onHash?: (hash: string) => void,
): Promise<Submitted> {
  const s = server(cfg)
  const signedXdr = await sign(prepared.tx.toXDR(), cfg.networkPassphrase)
  const signed = TransactionBuilder.fromXDR(signedXdr, cfg.networkPassphrase) as Transaction
  const hash = toHex(signed.hash())
  onHash?.(hash)
  for (let attempt = 0; attempt < 4; attempt++) {
    const sent = await s.sendTransaction(signed)
    if (sent.status === 'PENDING' || sent.status === 'DUPLICATE') return waitFor(cfg, hash, signedXdr)
    if (sent.status === 'TRY_AGAIN_LATER') {
      await sleep(2000 * (attempt + 1))
      const known = await s.getTransaction(hash)
      if (known.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return waitFor(cfg, hash, signedXdr)
      continue // resend the same, still-valid envelope
    }
    const detail = sent.errorResult ? sent.errorResult.result.type : 'ERROR'
    throw new Error(`sendTransaction ${sent.status}: ${detail}`)
  }
  return { hash, status: 'UNCONFIRMED', ledger: null, createdAt: null, feeCharged: null, returnValue: undefined, envelopeXdr: signedXdr, resultXdr: null }
}
