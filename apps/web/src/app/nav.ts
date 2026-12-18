/** App navigation: one list, used by the top bar, the phone menu and the page search. */
import {
  BarChart3,
  FileCheck2,
  FileText,
  FlaskConical,
  GraduationCap,
  Handshake,
  Layers,
  LayoutDashboard,
  Network,
  ShieldCheck,
  Vault,
  Waypoints,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  hint: string
  icon: LucideIcon
}

export interface NavGroup {
  id: string
  label: string
  icon: LucideIcon
  items: NavItem[]
}

/** Shown as tabs in the top bar: the pages of the Testnet demo loop. */
export const PRIMARY: NavItem[] = [
  { to: '/overview', label: 'Overview', hint: 'Totals and the guided demo', icon: LayoutDashboard },
  { to: '/invoices', label: 'Invoices', hint: 'Create, confirm and import invoices', icon: FileText },
  { to: '/network', label: 'Network', hint: 'Who owes whom', icon: Network },
  { to: '/vault', label: 'Vault', hint: 'Deposit and withdraw', icon: Vault },
  { to: '/settlements', label: 'Settlements', hint: 'Open, settled and closed plans', icon: Waypoints },
]

/** Shown as menus in the top bar. */
export const GROUPS: NavGroup[] = [
  {
    id: 'plan',
    label: 'Plan',
    icon: Layers,
    items: [
      { to: '/simulator', label: 'Simulator', hint: 'Preview a plan before you propose it', icon: FlaskConical },
      { to: '/planner', label: 'Planner', hint: 'Cut a whole network into plans', icon: Layers },
      { to: '/pilot', label: 'Pilot', hint: 'How a four-week Testnet trial would run', icon: Handshake },
    ],
  },
  {
    id: 'proof',
    label: 'Proof',
    icon: ShieldCheck,
    items: [
      { to: '/verify', label: 'Verify', hint: 'Check a plan, transaction or bundle', icon: ShieldCheck },
      { to: '/evidence', label: 'Evidence', hint: 'Bundles from Testnet runs', icon: FileCheck2 },
      { to: '/benchmark', label: 'Benchmark', hint: 'Methods compared on the same network', icon: BarChart3 },
      { to: '/judge', label: 'For judges', hint: 'A short review path', icon: GraduationCap },
    ],
  },
]

export const ALL_ITEMS: NavItem[] = [...PRIMARY, ...GROUPS.flatMap((g) => g.items)]

/** Which nav entry a path belongs to. Plan detail pages sit under Settlements. */
export function activeFor(path: string): string | null {
  if (path.startsWith('/plan/')) return '/settlements'
  const hit = ALL_ITEMS.find((i) => path === i.to || path.startsWith(`${i.to}/`))
  return hit?.to ?? null
}

/** Shortcut label: ⌘K on Apple devices, Ctrl K elsewhere. */
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
