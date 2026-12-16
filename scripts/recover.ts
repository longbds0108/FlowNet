/**
 * Direct-RPC recovery tools (spec §6.3, T19). They need only the contract ID,
 * the plan hash and the owner's wallet: no FlowNet API, indexer or web app.
 *
 *   node scripts/cancel.ts   --plan <hash> --as <identity>     # member cancels before settle
 *   node scripts/expire.ts   --plan <hash> [--as <identity>]    # anyone, at or after expiry
 *   node scripts/withdraw.ts --as <identity> [--amount 1.5]     # owner withdraws available (default: all)
 *
 * <identity> is a Stellar CLI key name (e.g. fn-a). Contract ID comes from
 * config/testnet.json or --contract.
 */
import { formatAmount, parseAmount, sc } from '@flownet/schema'

import { actor, arg, chainConfig, loadDeployment } from './lib/env.ts'
import { FlowNet } from './lib/flownet.ts'

export async function run(action: 'cancel' | 'expire' | 'withdraw') {
  const d = loadDeployment()
  const contract = arg('contract')
  if (contract) d.flownet_contract_id = contract
  const cfg = chainConfig(d)
  const who = actor(arg('as', 'fn-d')!)
  const fn = new FlowNet(d, cfg, who.address)

  if (action === 'withdraw') {
    const v = await fn.vault(who.address)
    console.log(`vault ${who.address}: available ${formatAmount(v.available)} · locked ${formatAmount(v.locked)}`)
    const amountArg = arg('amount')
    const amount = amountArg ? parseAmount(amountArg) : v.available
    if (amount <= 0n) {
      console.log(v.locked > 0n ? 'Nothing available. Locked funds need cancel or expire on their plan first.' : 'Nothing to withdraw.')
      return
    }
    await fn.call(who, 'withdraw', [sc.address(who.address), sc.i128(amount)], `withdraw ${formatAmount(amount)}`)
    return
  }

  const plan = arg('plan')
  if (!plan) throw new Error('--plan <hash> is required')
  const p = await fn.plan(plan)
  if (!p) throw new Error('Plan not found on this contract (or archived: restore first).')
  console.log(`plan ${plan}: ${p.status}, expires ${new Date(Number(p.expiresAt) * 1000).toISOString()}`)
  if (action === 'cancel') {
    await fn.call(who, 'cancel', [sc.bytes32(plan), sc.address(who.address)], 'cancel')
  } else {
    await fn.call(who, 'expire', [sc.bytes32(plan)], 'expire')
  }
  const after = await fn.plan(plan)
  console.log(`plan is now ${after?.status}. Each owner can withdraw with: node scripts/withdraw.ts --as <identity>`)
}

export function main(action: 'cancel' | 'expire' | 'withdraw') {
  run(action).catch((e) => {
    console.error(`FAILED: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
