import { describe, expect, it } from 'vitest'

import { buildInvite, INVITE_MAX_INVOICES, parseInvite } from './invite'

const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
const ID1 = 'ab'.repeat(32)
const ID2 = 'cd'.repeat(32)

describe('group invites', () => {
  it('round-trips wallets and invoices through the fragment', () => {
    const link = buildInvite('https://example.test', '', { wallets: [B, A], invoices: [ID2, ID1] })
    expect(link.startsWith('https://example.test/group#')).toBe(true)
    const parsed = parseInvite(link.split('#')[1])
    expect(parsed).toEqual({ wallets: [A, B].sort(), invoices: [ID1, ID2] })
  })

  it('keeps the base path of a sub-path deployment', () => {
    const link = buildInvite('https://user.github.io', '/FlowNet/', { wallets: [A], invoices: [] })
    expect(link.startsWith('https://user.github.io/FlowNet/group#')).toBe(true)
  })

  it('refuses secrets, bad IDs and oversized groups when building', () => {
    expect(() => buildInvite('https://x', '', { wallets: ['S' + 'A'.repeat(55)], invoices: [] })).toThrow(/public G-address/)
    expect(() => buildInvite('https://x', '', { wallets: [A], invoices: ['zz'] })).toThrow(/64-character/)
    const many = Array.from({ length: INVITE_MAX_INVOICES + 1 }, (_, k) => k.toString(16).padStart(64, '0'))
    expect(() => buildInvite('https://x', '', { wallets: [A], invoices: many })).toThrow(/at most/)
  })

  it('parses only well-formed links and explains what is wrong with the rest', () => {
    expect(parseInvite('')).toMatchObject({ error: expect.stringContaining('no group') })
    expect(parseInvite(`#v=1&w=${A}&i=${ID1}`)).toEqual({ wallets: [A], invoices: [ID1] })
    expect(parseInvite(`#v=2&w=${A}`)).toMatchObject({ error: expect.stringContaining('format') })
    expect(parseInvite('#v=1&w=GBAD')).toMatchObject({ error: expect.stringContaining('Not a valid') })
    expect(parseInvite(`#v=1&w=${A}&i=xyz`)).toMatchObject({ error: expect.stringContaining('64 hex') })
    expect(parseInvite('#v=1&w=')).toMatchObject({ error: expect.stringContaining('no wallets') })
  })
})
