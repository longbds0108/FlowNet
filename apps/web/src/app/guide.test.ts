import { describe, expect, it } from 'vitest'
import type { InvoiceView, PlanView } from '@flownet/schema'

import { demoSteps, nextStep } from './guide'

const inv = (status: InvoiceView['status']): InvoiceView => ({
  id: 'I1',
  creditor: 'G_B',
  debtor: 'G_A',
  face: 10n,
  remaining: 10n,
  dueAt: 0n,
  partialOk: true,
  version: 1n,
  status,
  lockPlan: null,
})

const plan = (status: PlanView['status'], hash = 'ab'.repeat(32)) =>
  ({ hash, status, members: [], lines: [], nets: [] }) as unknown as PlanView

const done = (steps: ReturnType<typeof demoSteps>) => Object.fromEntries(steps.map((s) => [s.id, s.done]))

describe('guided demo', () => {
  it('starts with nothing done when there is no wallet and no contract data', () => {
    const steps = demoSteps({ connected: false, invoices: [], plans: [], vault: null })
    expect(steps.every((s) => !s.done)).toBe(true)
    expect(nextStep(steps)?.id).toBe('connect')
  })

  it('marks an invoice as done only when the contract holds one', () => {
    const steps = demoSteps({ connected: true, invoices: [inv('Pending')], plans: [], vault: null })
    expect(done(steps)).toMatchObject({ connect: true, invoice: true, accept: false })
  })

  it('treats a Pending invoice as not accepted', () => {
    const steps = demoSteps({ connected: true, invoices: [inv('Rejected')], plans: [], vault: null })
    expect(done(steps).accept).toBe(false)
    const accepted = demoSteps({ connected: true, invoices: [inv('Open')], plans: [], vault: null })
    expect(done(accepted).accept).toBe(true)
  })

  it('needs locked or available funds before the deposit step is done', () => {
    const empty = demoSteps({ connected: true, invoices: [], plans: [], vault: { available: 0n, locked: 0n } as never })
    expect(done(empty).deposit).toBe(false)
    const funded = demoSteps({ connected: true, invoices: [], plans: [], vault: { available: 0n, locked: 5n } as never })
    expect(done(funded).deposit).toBe(true)
  })

  it('moves through propose, approve and settle as the plan status changes', () => {
    const proposed = demoSteps({ connected: true, invoices: [], plans: [plan('Approving')], vault: null })
    expect(done(proposed)).toMatchObject({ propose: true, approve: false, settle: false })

    const ready = demoSteps({ connected: true, invoices: [], plans: [plan('Ready')], vault: null })
    expect(done(ready)).toMatchObject({ approve: true, settle: false })

    const settled = demoSteps({ connected: true, invoices: [], plans: [plan('Settled', 'cd'.repeat(32))], vault: null })
    expect(done(settled)).toMatchObject({ approve: true, settle: true, verify: true })
  })

  it('links verify to the settled plan hash', () => {
    const hash = 'cd'.repeat(32)
    const steps = demoSteps({ connected: true, invoices: [], plans: [plan('Settled', hash)], vault: null })
    expect(steps.find((s) => s.id === 'verify')?.to).toBe(`/verify?plan=${hash}`)
  })

  it('reports no next step once everything is done', () => {
    const steps = demoSteps({
      connected: true,
      invoices: [inv('Paid')],
      plans: [plan('Settled')],
      vault: { available: 1n, locked: 0n } as never,
    })
    expect(nextStep(steps)).toBeUndefined()
  })
})
