/** Public deployment values only (spec §3.2): no secrets ever reach the browser. */
import deployment from '../../../../config/testnet.json'
import type { ChainConfig } from '@flownet/schema'

export const DEPLOYMENT = deployment

/** Empty IDs lock every Testnet write (spec §3.2). */
export const WRITES_CONFIGURED = Boolean(deployment.flownet_contract_id && deployment.expected_sac_id)

/** Only https endpoints from the config are used as fallbacks. None are added by default. */
const FALLBACKS = (deployment.rpc_fallback_urls as string[]).filter((u) => /^https:\/\//.test(u))

export const CHAIN: ChainConfig = {
  rpcUrl: deployment.rpc_url,
  networkPassphrase: deployment.network_passphrase,
  contractId: deployment.flownet_contract_id,
  fallbackRpcUrls: FALLBACKS,
}

export const SAC: ChainConfig = { ...CHAIN, contractId: deployment.expected_sac_id }

/** Public account used only as the source of read-only simulations. */
export const READER = deployment.reader_account

export const ASSET = deployment.asset

export const explorerTx = (hash: string) => `${deployment.explorer_url}/tx/${hash}`
export const explorerContract = (id: string) => `${deployment.explorer_url}/contract/${id}`
export const explorerAccount = (id: string) => `${deployment.explorer_url}/account/${id}`

export const LIMITS = {
  minWindow: Number(deployment.limits.min_window),
  maxWindow: Number(deployment.limits.max_window),
  maxLines: Number(deployment.limits.max_lines),
  maxMembers: Number(deployment.limits.max_members),
}
