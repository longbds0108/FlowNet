/**
 * Group invite links. The whole group travels in the URL fragment (after #), so
 * browsers never send it to the server: the app keeps nothing on its side.
 * A fragment carries only public G-addresses and invoice IDs (64 hex characters):
 * no names, no document content, no secrets.
 *
 *   https://…/group#v=1&w=G…,G…&i=<hex>,<hex>
 */
import { StrKey } from '@stellar/stellar-sdk'

export interface Invite {
  wallets: string[]
  invoices: string[]
}

export const INVITE_VERSION = '1'
/** Keeps a link well under the length browsers and chat apps handle. */
export const INVITE_MAX_WALLETS = 4 * 12
export const INVITE_MAX_INVOICES = 200

const HEX64 = /^[0-9a-f]{64}$/

/** Link for a group, e.g. origin "https://flownet-alpha.vercel.app" and base "" (or "/FlowNet"). */
export function buildInvite(origin: string, base: string, invite: Invite): string {
  const wallets = [...new Set(invite.wallets)].sort()
  const invoices = [...new Set(invite.invoices.map((i) => i.toLowerCase()))].sort()
  if (wallets.length > INVITE_MAX_WALLETS) throw new Error(`A group invite holds at most ${INVITE_MAX_WALLETS} wallets.`)
  if (invoices.length > INVITE_MAX_INVOICES) throw new Error(`A group invite holds at most ${INVITE_MAX_INVOICES} invoices.`)
  for (const w of wallets) if (!StrKey.isValidEd25519PublicKey(w)) throw new Error('Every wallet must be a public G-address.')
  for (const i of invoices) if (!HEX64.test(i)) throw new Error('Every invoice must be a 64-character ID.')
  const fragment = new URLSearchParams({ v: INVITE_VERSION, w: wallets.join(','), i: invoices.join(',') }).toString()
  return `${origin.replace(/\/+$/, '')}${base.replace(/\/+$/, '')}/group#${fragment}`
}

/** Reads an invite from a location hash (with or without the leading #). Never throws. */
export function parseInvite(hash: string): Invite | { error: string } {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (!params.has('w') && !params.has('i')) return { error: 'This link has no group in it. Ask the person who sent it for a new link.' }
  if (params.get('v') !== INVITE_VERSION) return { error: 'This invite uses a format this app does not read. Ask for a new link.' }
  const wallets = (params.get('w') ?? '').split(',').filter(Boolean)
  const invoices = (params.get('i') ?? '').split(',').filter(Boolean)
  if (wallets.length === 0) return { error: 'The invite lists no wallets.' }
  if (wallets.length > INVITE_MAX_WALLETS || invoices.length > INVITE_MAX_INVOICES) return { error: 'The invite is larger than the app accepts.' }
  const badWallet = wallets.find((w) => !StrKey.isValidEd25519PublicKey(w))
  if (badWallet) return { error: `Not a valid Stellar address in the invite: ${badWallet.slice(0, 6)}…` }
  const badInvoice = invoices.find((i) => !HEX64.test(i))
  if (badInvoice) return { error: 'An invoice ID in the invite is not 64 hex characters.' }
  return { wallets: [...new Set(wallets)], invoices: [...new Set(invoices)] }
}
