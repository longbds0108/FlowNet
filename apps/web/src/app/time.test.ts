import { describe, expect, it } from 'vitest'

import { bothTimes, localTime, time } from './time'

// 2026-12-15 15:41:00 UTC
const SEC = Date.UTC(2026, 11, 15, 15, 41) / 1000

describe('times', () => {
  it('UTC text is exact and labelled', () => {
    expect(time(SEC)).toBe('2026-12-15 15:41:00 UTC')
  })

  it('local time carries its zone, as "15 Dec 22:41 GMT+7" in Vietnam', () => {
    // The runner's own zone (Intl follows TZ), so this holds in CI (UTC) and on a laptop in GMT+7.
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'shortOffset' }).formatToParts(new Date(SEC * 1000))
    const zone = fmt.find((p) => p.type === 'timeZoneName')!.value
    expect(localTime(SEC)).toMatch(new RegExp(`^\\d{1,2} Dec( \\d{4})? \\d{2}:\\d{2} ${zone.replace('+', '\\+')}$`))
  })

  it('a transaction review shows both clocks', () => {
    expect(bothTimes(SEC)).toBe(`${localTime(SEC)} (2026-12-15 15:41:00 UTC)`)
  })
})
