import { describe, expect, it } from 'vitest'
import { Account, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk'

import { checkSigned } from './signCheck'

const user = Keypair.random()
const other = Keypair.random()

function build(fee = '100') {
  return new TransactionBuilder(new Account(user.publicKey(), '1'), { fee, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.bumpSequence({ bumpTo: '5' }))
    .setTimeout(60)
    .build()
}

function signAs(xdr: string, kp: Keypair, passphrase: string) {
  const tx = TransactionBuilder.fromXDR(xdr, passphrase)
  tx.sign(kp)
  return tx.toXDR()
}

describe('checkSigned', () => {
  const original = build().toXDR()

  it('accepts the same envelope signed for Testnet by the connected account', () => {
    expect(() => checkSigned(original, signAs(original, user, Networks.TESTNET), user.publicKey(), Networks.TESTNET)).not.toThrow()
  })

  it('rejects a signature made for another network (wallet left on Mainnet)', () => {
    expect(() => checkSigned(original, signAs(original, user, Networks.PUBLIC), user.publicKey(), Networks.TESTNET)).toThrow(/Testnet/)
  })

  it('rejects a signature from a different account', () => {
    expect(() => checkSigned(original, signAs(original, other, Networks.TESTNET), user.publicKey(), Networks.TESTNET)).toThrow(/connected account/)
  })

  it('rejects an envelope the wallet changed (e.g. a different fee)', () => {
    const changed = signAs(build('5000').toXDR(), user, Networks.TESTNET)
    expect(() => checkSigned(original, changed, user.publicKey(), Networks.TESTNET)).toThrow(/different transaction/)
  })

  it('rejects an unsigned envelope', () => {
    expect(() => checkSigned(original, original, user.publicKey(), Networks.TESTNET)).toThrow()
  })
})
