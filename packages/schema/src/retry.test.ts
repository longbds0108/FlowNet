import { test } from 'node:test'
import assert from 'node:assert/strict'

import { HttpError, backoffDelay, isPermanent, withRetry, withTimeout } from './retry.ts'

const noSleep = async () => {}

test('backoff grows and stays under its cap, with full jitter', () => {
  assert.equal(
    backoffDelay(0, 400, 4000, () => 0.999),
    399,
  )
  assert.equal(
    backoffDelay(1, 400, 4000, () => 0.999),
    799,
  )
  assert.equal(
    backoffDelay(3, 400, 4000, () => 0.999),
    3196,
  )
  assert.equal(
    backoffDelay(9, 400, 4000, () => 0.999),
    3996,
    'capped at maxMs',
  )
  assert.equal(
    backoffDelay(5, 400, 4000, () => 0),
    0,
    'jitter can be zero',
  )
})

test('a transient failure is retried until it succeeds', async () => {
  let calls = 0
  const waits: number[] = []
  const v = await withRetry(
    async () => {
      calls++
      if (calls < 3) throw new Error('socket hang up')
      return 'ok'
    },
    { sleep: async (ms) => void waits.push(ms), random: () => 0.5 },
  )
  assert.equal(v, 'ok')
  assert.equal(calls, 3)
  assert.equal(waits.length, 2, 'one wait before each retry')
})

test('retries are capped: 1 try plus 3 retries, then the last error is thrown', async () => {
  let calls = 0
  await assert.rejects(
    withRetry(
      async () => {
        calls++
        throw new Error(`fail ${calls}`)
      },
      { sleep: noSleep },
    ),
    /fail 4/,
  )
  assert.equal(calls, 4)
})

test('a 4xx response that is not 408 or 429 is not retried', async () => {
  let calls = 0
  await assert.rejects(
    withRetry(
      async () => {
        calls++
        throw new HttpError(400, 'bad request')
      },
      { sleep: noSleep },
    ),
    HttpError,
  )
  assert.equal(calls, 1)
})

test('408, 429 and 5xx are retried', () => {
  assert.equal(isPermanent(new HttpError(408, 'x')), false)
  assert.equal(isPermanent(new HttpError(429, 'x')), false)
  assert.equal(isPermanent(new HttpError(503, 'x')), false)
  assert.equal(isPermanent(new HttpError(404, 'x')), true)
})

test('contract simulation failures are permanent: same data, same answer', async () => {
  const sim = Object.assign(new Error('Plan not found (#156)'), { name: 'SimulationFailed' })
  let calls = 0
  await assert.rejects(
    withRetry(
      async () => {
        calls++
        throw sim
      },
      { sleep: noSleep },
    ),
  )
  assert.equal(calls, 1)
})

test('withTimeout rejects a request that never answers', async () => {
  const never = new Promise<never>(() => {})
  await assert.rejects(withTimeout(never, 20, 'slow endpoint'), /slow endpoint: no answer after 20 ms/)
})

test('withTimeout passes through a fast answer', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 1000, 'fast'), 7)
})
