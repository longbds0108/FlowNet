/**
 * Retry with exponential backoff and full jitter, for reads against RPC and
 * Horizon. Writes never go through here: a sent transaction is never resent
 * automatically (spec §10.3).
 */

/** An HTTP response with a status code. Used to tell transient from permanent failures. */
export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

/** Errors that will not change if the same request is repeated: bad input, wrong data, missing resource. */
export function isPermanent(e: unknown): boolean {
  if (e instanceof HttpError) {
    // 408 timeout and 429 rate limit are worth another try; other 4xx are not.
    return e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429
  }
  // Contract simulation errors (SimulationFailed) carry a `raw` field from the RPC.
  // They describe the data, so repeating the request gives the same answer.
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'SimulationFailed'
}

export interface RetryOptions {
  /** Retries after the first attempt. Default 3, so up to 4 requests in total. */
  retries?: number
  /** Backoff base in ms. The delay before retry n is random in [0, min(maxMs, baseMs * 2^n)). Default 400. */
  baseMs?: number
  /** Cap for one delay in ms. Default 4000. */
  maxMs?: number
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>
  /** Injected for tests; returns a value in [0, 1). */
  random?: () => number
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Delay before retry number `n` (0-based), with full jitter. */
export function backoffDelay(n: number, baseMs: number, maxMs: number, random: () => number): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** n)
  return Math.floor(random() * ceiling)
}

/** Run `fn` again after a transient failure. Permanent errors are thrown at once. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3
  const baseMs = opts.baseMs ?? 400
  const maxMs = opts.maxMs ?? 4000
  const sleep = opts.sleep ?? wait
  const random = opts.random ?? Math.random
  let last: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      if (isPermanent(e) || attempt === retries) break
      await sleep(backoffDelay(attempt, baseMs, maxMs, random))
    }
  }
  throw last
}

/** Reject if `p` does not settle within `ms`. The underlying request is not cancelled. */
export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(408, `${label}: no answer after ${ms} ms`)), ms)
  })
  return Promise.race([p, guard]).finally(() => clearTimeout(timer))
}

/** fetch with a timeout; non-2xx responses become HttpError so retry can classify them. */
export async function fetchJson<T>(url: string, timeoutMs = 15_000): Promise<{ status: number; body: T | null }> {
  const r = await withTimeout(fetch(url), timeoutMs, url)
  if (r.status === 404) return { status: 404, body: null }
  if (!r.ok) throw new HttpError(r.status, `${url}: HTTP ${r.status}`)
  return { status: r.status, body: (await r.json()) as T }
}
