/**
 * Stellar Wallets Kit setup. One place that knows about the kit, so the rest of
 * the app only sees `Wallet` from state.tsx.
 *
 * Included: the kit's default modules (Varial/Freighter, xBull, Albedo, Lobstr,
 * Rabet, Hana, Klever, OneKey, Bitget, MetaMask, …) and Ledger. WalletConnect
 * is left out on purpose: it needs a project ID, which this build does not have.
 *
 * Loaded on demand (dynamic import from state.tsx) so read-only visitors never
 * download the wallet adapters.
 */
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk'
import { defaultModules } from '@creit.tech/stellar-wallets-kit/modules/utils'
import { LedgerModule } from '@creit.tech/stellar-wallets-kit/modules/ledger'
import { KitEventType, Networks, SwkAppLightTheme } from '@creit.tech/stellar-wallets-kit/types'

let ready = false

export function kit(): typeof StellarWalletsKit {
  if (!ready) {
    StellarWalletsKit.init({
      modules: [...defaultModules(), new LedgerModule()],
      network: Networks.TESTNET,
      theme: {
        ...SwkAppLightTheme,
        primary: '#006b60',
        'primary-foreground': '#ffffff',
        foreground: '#102a35',
        'foreground-strong': '#102a35',
        'border-radius': '12px',
        'font-family': "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
      },
      authModal: { showInstallLabel: true, hideUnsupportedWallets: false },
    })
    ready = true
  }
  return StellarWalletsKit
}

export { KitEventType }

/** Kit and wallet errors are plain objects ({ code, message }); normalise them. */
export function kitError(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}

export function walletName(): string | null {
  try {
    return kit().selectedModule.productName
  } catch {
    return null
  }
}

/** Some wallets (Albedo, Lobstr, …) cannot tell which network they are on. */
export async function walletNetwork(): Promise<string | null> {
  try {
    return (await kit().getNetwork()).networkPassphrase
  } catch {
    return null
  }
}
