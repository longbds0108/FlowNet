/**
 * Writes the status section of README.md from docs/status.json, so the README
 * and /judge always show the same states.
 *
 *   node scripts/render-status.ts          rewrite the section
 *   node scripts/render-status.ts --check  exit 1 if README.md is out of date (used in CI)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BEGIN = '<!-- status:begin -->'
const END = '<!-- status:end -->'
const LABEL: Record<string, string> = { DONE: 'Done', PARTIAL: 'Partly done', NOT_RUN: 'NOT_RUN', TODO_HUMAN: 'TODO (human)' }

interface Item {
  id: string
  state: string
  item: string
  evidence: string
}
interface Status {
  updated: string
  areas: { area: string; items: Item[] }[]
}

export function renderSection(status: Status): string {
  const counts: Record<string, number> = {}
  for (const a of status.areas) for (const it of a.items) counts[it.state] = (counts[it.state] ?? 0) + 1
  const words: Record<string, string> = { DONE: 'done', PARTIAL: 'partly done', NOT_RUN: 'not run', TODO_HUMAN: 'TODO (human)' }
  const summary = Object.keys(LABEL)
    .filter((k) => counts[k])
    .map((k) => `${counts[k]} ${words[k]}`)
    .join(' · ')
  const rows = status.areas.flatMap((a) => a.items.map((it) => `| ${a.area} | ${it.id} | ${LABEL[it.state] ?? it.state} | ${it.item} | ${it.evidence} |`))
  return [
    BEGIN,
    `Generated from docs/status.json by scripts/render-status.ts. Edit that file, not this table.`,
    `Updated ${status.updated}: ${summary}. Live version: [/judge](https://flownet-alpha.vercel.app/judge).`,
    '',
    '| Area | ID | State | Item | Evidence |',
    '|---|---|---|---|---|',
    ...rows,
    END,
  ].join('\n')
}

export function replaceSection(readme: string, section: string): string {
  const a = readme.indexOf(BEGIN)
  const b = readme.indexOf(END)
  if (a === -1 || b === -1 || b < a) throw new Error(`README.md needs the markers ${BEGIN} and ${END}`)
  return readme.slice(0, a) + section + readme.slice(b + END.length)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const readmePath = `${ROOT}README.md`
  const status = JSON.parse(readFileSync(`${ROOT}docs/status.json`, 'utf8')) as Status
  const current = readFileSync(readmePath, 'utf8')
  const next = replaceSection(current, renderSection(status))
  if (process.argv.includes('--check')) {
    if (next !== current) {
      console.error('README.md status section is out of date. Run: npm run status:render')
      process.exit(1)
    }
    console.log('README.md status section matches docs/status.json')
  } else {
    writeFileSync(readmePath, next)
    console.log('README.md status section written')
  }
}
