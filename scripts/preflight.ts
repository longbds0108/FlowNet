/** Spec §3.1: network, protocol, SAC derivation, decimals and contract config. */
import { preflight } from '@flownet/schema'

import { actor, chainConfig, loadDeployment } from './lib/env.ts'
import { FlowNet } from './lib/flownet.ts'

const d = loadDeployment()
const cfg = chainConfig(d)
const pf = await preflight(cfg, d.protocol_version)
console.log(`RPC ${d.rpc_url}: protocol ${pf.protocolVersion}, latest ledger ${pf.latestLedger}, retention ${pf.retentionWindow} ledgers`)
const fn = new FlowNet(d, cfg, actor('fn-d').address)
const problems = [...pf.problems, ...(await fn.checkAsset())]
console.log(`contract ${d.flownet_contract_id} · token ${d.expected_sac_id} (${d.asset.code}${d.asset.simulated ? ', simulated asset' : ''})`)
console.log(`liability ${await fn.liability()} · surplus ${await fn.surplus()}`)
if (problems.length) {
  console.error(`WRITE LOCKED: ${problems.join('; ')}`)
  process.exit(1)
}
console.log('OK: network, passphrase, protocol, SAC, decimals and contract config match.')
