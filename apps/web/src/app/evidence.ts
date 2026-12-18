/** Public evidence index written by scripts/publish-evidence.ts. */
import { useEffect, useState } from 'react'
import { withBase } from '../lib/base'

export interface BundleEntry {
  epoch: string
  run_id: string
  path: string
  scenario: string
  acceptance_cases: string[]
  utc: string
  source: string | null
  data_class: string
  plan_hash: string | null
  tx_count: number
  tx_hashes: string[]
  files: string[]
  metrics: Record<string, string>
  verification: { label: string; exit: number; flags: string[]; plan_status: string | null; checked_at_utc: string; mode: string }
}

export interface UiRunEntry {
  file: string
  path: string
  run_id: string
  utc: string
  signed_via: string | null
  wallet: string | null
  plan_hash: string | null
  verification: BundleEntry['verification']
}

export interface EvidenceIndex {
  generated_at_utc: string
  bundles: BundleEntry[]
  /** Bundles exported from the web app (evidence/ui/). Optional: older indexes have none. */
  ui_runs?: UiRunEntry[]
}

let cached: Promise<EvidenceIndex> | null = null

export function loadIndex(): Promise<EvidenceIndex> {
  cached ??= fetch(withBase('/data/evidence-index.json')).then((r) => {
    if (!r.ok) throw new Error(`evidence index: HTTP ${r.status}`)
    return r.json() as Promise<EvidenceIndex>
  })
  cached.catch(() => (cached = null))
  return cached
}

export function useEvidenceIndex(): { index: EvidenceIndex | null; error: string | null } {
  const [s, setS] = useState<{ index: EvidenceIndex | null; error: string | null }>({ index: null, error: null })
  useEffect(() => {
    let live = true
    loadIndex()
      .then((index) => live && setS({ index, error: null }))
      .catch((e) => live && setS({ index: null, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      live = false
    }
  }, [])
  return s
}

export async function fetchBundleFiles(entry: BundleEntry): Promise<[string, Uint8Array][]> {
  return Promise.all(
    entry.files.map(async (f) => {
      const r = await fetch(`${entry.path}${f}`)
      if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`)
      return [f, new Uint8Array(await r.arrayBuffer())] as [string, Uint8Array]
    }),
  )
}

export const VERDICT_TONE: Record<string, 'ok' | 'warn' | 'error' | 'info'> = {
  VERIFIED_ONCHAIN: 'ok',
  ARCHIVE_VERIFIED: 'ok',
  VERIFIED_LOCAL: 'info',
  PARTIAL: 'warn',
  ARCHIVE_ONLY: 'warn',
  DATA_MISMATCH: 'error',
}
