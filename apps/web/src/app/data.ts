/** Derived views over the chain snapshot. */
import { useEffect, useMemo, useState } from 'react'
import type { InvoiceView, PlanView, VaultView } from '@flownet/schema'

import { getVault } from './chain'
import { getLabels, useChain } from './state'

export function useInvoices(): { all: InvoiceView[]; unknown: string[] } {
  const { data } = useChain()
  return useMemo(() => {
    const all: InvoiceView[] = []
    const unknown: string[] = []
    data?.invoices.forEach((v, id) => (v === 'unknown' ? unknown.push(id) : all.push(v)))
    return { all, unknown }
  }, [data])
}

export function usePlans(): PlanView[] {
  const { data } = useChain()
  return useMemo(() => {
    const out: PlanView[] = []
    data?.plans.forEach((v) => v !== 'unknown' && out.push(v))
    return out.sort((a, b) => Number(b.createdAt - a.createdAt))
  }, [data])
}

export function referenceOf(id: string): string | null {
  return getLabels()[id] ?? null
}

/** Live vault read for one address, refreshed with the chain snapshot. */
export function useVault(address: string | null): { vault: VaultView | null; error: string | null } {
  const { data } = useChain()
  const [state, setState] = useState<{ key: string; vault: VaultView | null; error: string | null }>({ key: '', vault: null, error: null })
  const key = `${address}:${data?.syncedAt ?? ''}`
  useEffect(() => {
    if (!address) return
    let live = true
    getVault(address)
      .then((v) => live && setState({ key, vault: v, error: null }))
      .catch((e) => live && setState({ key, vault: null, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      live = false
    }
  }, [address, key])
  if (!address) return { vault: null, error: null }
  return { vault: state.vault, error: state.error }
}

export const nowSec = () => BigInt(Math.floor(Date.now() / 1000))

export function download(name: string, body: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([body], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
