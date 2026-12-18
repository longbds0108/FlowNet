/** The FUSD changeTrust request, shared by Vault and the faucet so the signing dialog reads the same everywhere. */
import type { ReactNode } from 'react'
import { Asset, Operation } from '@stellar/stellar-sdk'

import { DEPLOYMENT } from './config'
import type { TxRequest } from './tx'

const code = DEPLOYMENT.asset.code

export function trustlineRequest(onConfirmed?: () => void): TxRequest {
  return {
    title: `Add ${code} trustline`,
    method: 'changeTrust',
    args: [],
    operation: Operation.changeTrust({ asset: new Asset(code, DEPLOYMENT.asset.issuer) }),
    summary: [
      [
        'Asset',
        <>
          {code} · issuer <span className="mono break">{DEPLOYMENT.asset.issuer}</span>
        </>,
      ],
      ['Limit', 'Maximum (default)'],
    ] as [string, ReactNode][],
    statement: `Lets this account hold ${code}, the simulated test asset FlowNet uses on Testnet. No ${code} moves in this transaction.`,
    onConfirmed,
  }
}
