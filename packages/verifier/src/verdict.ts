/** Verdict logic shared by the CLI and the web /verify page (no Node APIs). */
import { checkBundle, type Bundle, type Check } from './checks.ts'
import { checkOnline } from './online.ts'

export { bundleFrom, checkBundle, type Bundle, type Check } from './checks.ts'

export interface Verdict {
  label: 'VERIFIED_ONCHAIN' | 'VERIFIED_LOCAL' | 'PARTIAL' | 'ARCHIVE_ONLY' | 'DATA_MISMATCH'
  exit: 0 | 1 | 2
  flags: string[]
  checks: Check[]
  plan_status: string | null
}

export async function verifyBundle(b: Bundle, opts: { offline?: boolean; rpcUrl?: string } = {}): Promise<Verdict> {
  const { checks, facts } = checkBundle(b)
  let archived = false
  if (!opts.offline && facts.manifest?.source === 'testnet') {
    const url = opts.rpcUrl ?? 'https://soroban-testnet.stellar.org'
    try {
      const o = await checkOnline(b, url)
      checks.push(...o.checks)
      archived = o.archived
    } catch (e) {
      checks.push({ id: 'rpc', status: 'MISSING', detail: `RPC unavailable: ${e instanceof Error ? e.message : String(e)}`, source: 'rpc' })
    }
  }
  const flags: string[] = []
  if (checks.some((c) => c.id === 'optimality' && c.status === 'UNCHECKED')) flags.push('OPTIMALITY_UNCHECKED')
  const settled = facts.status === 'Settled'
  if (!settled) flags.push(`PLAN_${String(facts.status ?? 'UNKNOWN').toUpperCase()}`)

  let label: Verdict['label']
  let exit: Verdict['exit']
  if (checks.some((c) => c.status === 'FAIL')) {
    label = 'DATA_MISMATCH'
    exit = 1
  } else if (archived) {
    label = 'ARCHIVE_ONLY'
    exit = 2
  } else if (checks.some((c) => c.status === 'MISSING')) {
    label = 'PARTIAL'
    exit = 2
  } else {
    label = opts.offline || facts.manifest?.source !== 'testnet' ? 'VERIFIED_LOCAL' : 'VERIFIED_ONCHAIN'
    exit = 0
  }
  return { label, exit, flags, checks, plan_status: facts.status ?? null }
}

export {
  buildUiBundle,
  entriesFromUiBundle,
  isUiBundleText,
  UI_BUNDLE_FORMAT,
  type UiBundle,
  type UiBundleInput,
  type UiInvoiceState,
  type UiLine,
  type UiReceipt,
  type UiSnapshot,
} from './uiBundle.ts'
