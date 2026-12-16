/** Signature check shared by every wallet: no wallet SDK imports here. */
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import { toHex } from '@flownet/schema'

/**
 * Checks what came back from the wallet before anything is sent:
 * the envelope must be the one we built (same Testnet hash) and carry a valid
 * signature from `address` over that hash. A wallet on another network, or one
 * that altered the transaction, fails here instead of on-chain.
 */
export function checkSigned(original: string, signed: string, address: string, passphrase: string): void {
  const want = TransactionBuilder.fromXDR(original, passphrase).hash()
  const tx = TransactionBuilder.fromXDR(signed, passphrase)
  if (toHex(tx.hash()) !== toHex(want)) throw new Error('The wallet returned a different transaction than the one you reviewed. Nothing was sent.')
  const kp = Keypair.fromPublicKey(address)
  const hint = toHex(kp.signatureHint())
  const ok = tx.signatures.some((s) => toHex(s.hint.toBytes()) === hint && kp.verify(want, s.signature.toBytes()))
  if (!ok)
    throw new Error(
      'The wallet did not sign this transaction for Stellar Testnet with the connected account. Switch the wallet to Testnet and try again. Nothing was sent.',
    )
}
