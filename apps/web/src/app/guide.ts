/**
 * Guided demo checklist for /overview. Each step is marked done only from
 * state that was read from the contract (or from the connected wallet's vault).
 * Nothing here is stored in the browser, so a reload shows the same progress.
 */
import type { InvoiceView, PlanView, VaultView } from '@flownet/schema'

export interface DemoInput {
  connected: boolean
  invoices: readonly InvoiceView[]
  plans: readonly PlanView[]
  vault: VaultView | null
}

export interface DemoStep {
  id: 'connect' | 'invoice' | 'accept' | 'deposit' | 'propose' | 'approve' | 'settle' | 'verify'
  title: string
  detail: string
  /** App route that performs or shows this step. */
  to: string
  done: boolean
}

/** Invoice states reached only after the debtor accepted. */
const ACCEPTED: ReadonlySet<string> = new Set(['Open', 'Partial', 'Paid', 'Disputed'])

export function demoSteps(input: DemoInput): DemoStep[] {
  const { connected, invoices, plans, vault } = input
  const settled = plans.find((p) => p.status === 'Settled')
  const ready = plans.some((p) => p.status === 'Ready' || p.status === 'Settled')
  const funded = vault !== null && vault.available + vault.locked > 0n

  return [
    {
      id: 'connect',
      title: 'Connect a Testnet wallet',
      detail: 'Optional for reading. Needed to sign any step below. Use any wallet offered by Stellar Wallets Kit, set to Testnet.',
      to: '/overview',
      done: connected,
    },
    {
      id: 'invoice',
      title: 'Create an invoice',
      detail: 'The creditor creates an invoice from the Invoices page. Only a commitment to the document goes on chain.',
      to: '/invoices',
      done: invoices.length > 0,
    },
    {
      id: 'accept',
      title: 'Debtor accepts the invoice',
      detail: 'The debtor confirms the terms. Only accepted invoices can appear in a plan.',
      to: '/invoices',
      done: invoices.some((i) => ACCEPTED.has(i.status)),
    },
    {
      id: 'deposit',
      title: 'Deposit FUSD into the vault',
      detail: 'Liquidity that the plan may use. Locked funds stay visible until the plan settles, is cancelled or expires.',
      to: '/vault',
      done: funded,
    },
    {
      id: 'propose',
      title: 'Propose a plan from the simulator',
      detail: 'The solver computes the netting plan. The plan hash is the fingerprint every member approves.',
      to: '/simulator',
      done: plans.length > 0,
    },
    {
      id: 'approve',
      title: 'Every member approves the same hash',
      detail: 'Each party reviews its own change and signs. The plan becomes Ready only when all approvals are stored.',
      to: '/settlements',
      done: ready,
    },
    {
      id: 'settle',
      title: 'Settle in one transaction',
      detail: 'One contract call updates every invoice and makes every payout, or none of them.',
      to: '/settlements',
      done: settled !== undefined,
    },
    {
      id: 'verify',
      title: 'Verify the settlement',
      detail: 'Recompute the plan hash, the totals and the receipt in your browser against Testnet RPC.',
      to: settled ? `/verify?plan=${settled.hash}` : '/verify',
      done: settled !== undefined,
    },
  ]
}

/** The first step not yet done, so the page can highlight what to do next. */
export function nextStep(steps: readonly DemoStep[]): DemoStep | undefined {
  return steps.find((s) => !s.done)
}
