/** Shared setup for scripts: deployment config, test identities and signing. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import type { ChainConfig, Signer } from '@flownet/schema'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export interface Deployment {
  network_passphrase: string
  network_id: string
  rpc_url: string
  horizon_url: string
  reader_account: string
  demo_wallets: Record<string, string>
  explorer_url: string
  protocol_version: number
  asset: { code: string; issuer: string; decimals: number; simulated: boolean; label: string }
  expected_sac_id: string
  flownet_contract_id: string
  deployment_epoch: string
  start_ledger: number
  wasm_sha256: string
  limits: Record<string, number | string>
  toolchain: Record<string, string>
}

export function loadDeployment(file = process.env.FLOWNET_CONFIG ?? path.join(ROOT, 'config/testnet.json')): Deployment {
  const d = JSON.parse(readFileSync(file, 'utf8')) as Deployment
  if (!d.flownet_contract_id || !d.expected_sac_id) {
    throw new Error('Contract or SAC ID missing in config: Testnet writes are locked (spec §3.2).')
  }
  return d
}

export function chainConfig(d: Deployment): ChainConfig {
  return { rpcUrl: d.rpc_url, networkPassphrase: d.network_passphrase, contractId: d.flownet_contract_id }
}

export interface Actor {
  name: string
  address: string
  sign: Signer
}

/**
 * Test identities live in the local Stellar CLI keystore (`stellar keys`).
 * The secret is read into memory for signing and never written anywhere.
 */
export function actor(identity: string, label = identity): Actor {
  const secret = execFileSync('stellar', ['keys', 'secret', identity], { encoding: 'utf8' }).trim()
  const kp = Keypair.fromSecret(secret)
  return {
    name: label,
    address: kp.publicKey(),
    sign: async (envelope, passphrase) => {
      const tx = TransactionBuilder.fromXDR(envelope, passphrase)
      tx.sign(kp)
      return tx.toXDR()
    },
  }
}

export function gitSha(): string {
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim()
    return dirty ? `${sha}+dirty` : sha
  } catch {
    return 'unknown'
  }
}

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
