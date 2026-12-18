/** Times shown in the app: UTC for exact records, local with its zone for reading. */

export function time(sec: bigint | number): string {
  return new Date(Number(sec) * 1000)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, ' UTC')
}

const PARTS = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'shortOffset',
})

/** "15 Dec 22:41 GMT+7" in the viewer's time zone; the year is added when it is not the current one. */
export function localTime(sec: bigint | number): string {
  const d = new Date(Number(sec) * 1000)
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value])) as Record<string, string>
  const year = Number(p.year) === new Date().getFullYear() ? '' : ` ${p.year}`
  return `${p.day} ${p.month}${year} ${p.hour}:${p.minute} ${p.timeZoneName}`
}

/** Both clocks, for a transaction review: "15 Dec 22:41 GMT+7 (2026-12-15 15:41:00 UTC)". */
export function bothTimes(sec: bigint | number): string {
  return `${localTime(sec)} (${time(sec)})`
}
