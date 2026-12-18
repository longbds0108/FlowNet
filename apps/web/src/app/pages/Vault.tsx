import { useEffect, useState } from 'react'
import { formatAmount, formatAmountShort, parseAmount, sc } from '@flownet/schema'

import { accountInfo, getLiability, tokenBalance, type AccountInfo } from '../chain'
import { DEPLOYMENT, explorerAccount } from '../config'
import { nowSec, usePlans, useVault } from '../data'
import { FaucetButton } from '../Faucet'
import { trustlineRequest } from '../trustline'
import { Link } from '../router'
import { useChain, useWallet } from '../state'
import { useTx } from '../tx'
import { NoWalletPrimary, WriteButton } from '../WalletActions'
import { Amount, Card, Empty, Notice, PageHead, Short, Stat, StatusBadge, relative } from '../ui'
import { Wallet } from 'lucide-react'

const code = DEPLOYMENT.asset.code

/** needWallet: the button stays clickable and opens Connect wallet instead of doing nothing. */
function AmountForm({
  label,
  max,
  onSubmit,
  disabled,
  why,
  needWallet = false,
  onConnect,
}: {
  label: string
  max: bigint | null
  onSubmit: (units: bigint) => void
  disabled: boolean
  why: string | null
  needWallet?: boolean
  onConnect?: () => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const id = `amt-${label.toLowerCase()}`
  return (
    <form
      className="amount-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (needWallet) return onConnect?.()
        try {
          const units = parseAmount(text, 'Amount')
          if (units <= 0n) throw new Error('Amount must be greater than zero')
          if (max !== null && units > max) throw new Error(`At most ${formatAmountShort(max)} ${code}`)
          setError(null)
          onSubmit(units)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      }}
    >
      <label htmlFor={id} className="field-label">
        {label} ({code})
      </label>
      <div className="amount-form__row">
        <input
          id={id}
          className="input mono"
          inputMode="decimal"
          placeholder="0.0000000"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={`${id}-help`}
        />
        {max !== null && max > 0n && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setText(formatAmount(max))}>
            Max
          </button>
        )}
        <button className={needWallet ? 'btn btn--secondary is-locked' : 'btn btn--primary'} disabled={!needWallet && disabled} aria-describedby={`${id}-help`}>
          {needWallet && <Wallet size={14} aria-hidden="true" />} {label}
        </button>
      </div>
      <p id={`${id}-help`} className={error ? 'field-error' : 'field-help'}>
        {error ?? why ?? (max !== null ? `Up to ${formatAmountShort(max)} ${code}.` : '')}
      </p>
    </form>
  )
}

export default function VaultPage() {
  const w = useWallet()
  const chain = useChain()
  const tx = useTx()
  const plans = usePlans()
  const { vault, error } = useVault(w.address)
  const [wallet, setWallet] = useState<bigint | null>(null)
  const [acct, setAcct] = useState<AccountInfo | null>(null)
  const [acctErr, setAcctErr] = useState<string | null>(null)
  const [pool, setPool] = useState<{ liability: bigint; surplus: bigint } | null>(null)
  const synced = chain.data?.syncedAt
  const [recheck, setRecheck] = useState(0)

  useEffect(() => {
    getLiability()
      .then(setPool)
      .catch(() => setPool(null))
  }, [synced])

  useEffect(() => {
    if (!w.address) return
    let live = true
    tokenBalance(w.address).then((b) => live && setWallet(b))
    accountInfo(w.address)
      .then((a) => live && (setAcct(a), setAcctErr(null)))
      .catch((e) => live && setAcctErr(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [w.address, synced, recheck])

  const locking = w.address
    ? plans.filter(
        (p) => ['Proposed', 'Approving', 'Ready'].includes(p.status) && p.members.includes(w.address!) && p.reserved[p.members.indexOf(w.address!)] > 0n,
      )
    : []
  const now = nowSec()
  const writeBlock = !w.canSign
    ? 'Connect a wallet to deposit or withdraw. The button opens Connect wallet.'
    : chain.error
      ? 'Data is not current (RPC unreachable).'
      : chain.fromCache
        ? 'Syncing with Testnet; writes resume when the data is current.'
        : null
  const trustOk = acct?.trustline && acct.trustline.authorized

  return (
    <>
      <PageHead
        title="Vault"
        lead={`Deposit ${code} into the contract so approved plans can lock it. Locked money stays in the vault until the plan settles, is cancelled or expires.`}
        actions={!w.canSign ? <NoWalletPrimary /> : undefined}
      />

      <Card title="Contract-wide">
        <dl className="stats">
          <Stat label="Total owed to depositors">{pool ? <Amount units={pool.liability} /> : '—'}</Stat>
          <Stat label="Surplus (direct transfers, not owed)" hint="Tokens sent to the contract outside deposit are never credited to anyone.">
            {pool ? <Amount units={pool.surplus} /> : '—'}
          </Stat>
        </dl>
      </Card>

      {!w.address ? (
        <Card>
          <Empty title="No wallet selected.">
            Connect a wallet or view an address from the wallet menu at the top right. Deposits need a connected wallet.
          </Empty>
        </Card>
      ) : (
        <>
          <Card
            title="This wallet"
            actions={
              <a className="link-btn" href={explorerAccount(w.address)} target="_blank" rel="noreferrer">
                Explorer
              </a>
            }
          >
            {error && <Notice tone="error">Vault read failed: {error}</Notice>}
            {acctErr && <Notice tone="warn">Horizon unreachable: {acctErr}. XLM and trustline are unknown.</Notice>}
            <dl className="stats">
              <Stat label={`${code} in wallet`}>{wallet === null ? 'Unknown' : <Amount units={wallet} />}</Stat>
              <Stat label="Available in vault">{vault ? <Amount units={vault.available} /> : '—'}</Stat>
              <Stat label="Locked by plans">{vault ? <Amount units={vault.locked} /> : '—'}</Stat>
              <Stat label="XLM for fees">
                {acct?.xlm ? (
                  <span className="mono">{Number(acct.xlm).toLocaleString(undefined, { maximumFractionDigits: 2 })} XLM</span>
                ) : acct && !acct.exists ? (
                  'Account not funded'
                ) : (
                  '—'
                )}
              </Stat>
            </dl>
            {acct && !acct.exists && <Notice tone="warn">This account does not exist on Testnet yet. The faucet below asks Friendbot for Testnet XLM.</Notice>}
            {acct?.exists && !acct.trustline && (
              <div className="notice notice--warn trustline-cta" role="status">
                <p>
                  This wallet has no trustline to {code} yet, so it cannot hold or receive {code}. Adding one is a normal Stellar transaction signed by your
                  wallet; it reserves 0.5 XLM of your balance while the trustline exists.
                </p>
                <WriteButton
                  size="sm"
                  hint={false}
                  purpose={`add the ${code} trustline`}
                  onClick={() => tx.run(trustlineRequest(() => setRecheck((n) => n + 1)))}
                >
                  Add {code} trustline
                </WriteButton>
              </div>
            )}
            {(!acct?.exists || (acct?.trustline?.authorized && Number(acct.trustline.balance) < 50)) && (
              <div className="vault-faucet">
                <h3>Test funds</h3>
                <FaucetButton onFunded={() => setRecheck((n) => n + 1)} />
              </div>
            )}
            {acct?.trustline && !acct.trustline.authorized && (
              <Notice tone="error">The trustline to {code} is not authorised by the issuer. Transfers to this wallet will fail.</Notice>
            )}
          </Card>

          <div className="grid-2">
            <Card title="Deposit">
              <AmountForm
                label="Deposit"
                max={wallet}
                disabled={!!writeBlock || !trustOk}
                needWallet={!w.canSign}
                onConnect={w.connect}
                why={writeBlock ?? (!trustOk ? `Needs an authorised ${code} trustline.` : null)}
                onSubmit={(units) =>
                  tx.run({
                    title: `Deposit ${code}`,
                    method: 'deposit',
                    args: [sc.address(w.address!), sc.i128(units)],
                    summary: [
                      ['Amount', <Amount units={units} full />],
                      ['From', <Short value={w.address!} />],
                      ['To', 'FlowNet vault (this contract)'],
                    ],
                    statement: `Moves ${formatAmountShort(units)} ${code} from your wallet into the vault, credited to you as available. You can withdraw available funds at any time.`,
                  })
                }
              />
            </Card>
            <Card title="Withdraw">
              <AmountForm
                label="Withdraw"
                max={vault?.available ?? null}
                disabled={!!writeBlock || !vault || vault.available === 0n}
                needWallet={!w.canSign}
                onConnect={w.connect}
                why={
                  writeBlock ??
                  (vault && vault.available === 0n ? 'Nothing available. Locked funds return only when a plan settles, is cancelled or expires.' : null)
                }
                onSubmit={(units) =>
                  tx.run({
                    title: `Withdraw ${code}`,
                    method: 'withdraw',
                    args: [sc.address(w.address!), sc.i128(units)],
                    summary: [
                      ['Amount', <Amount units={units} full />],
                      ['To', <Short value={w.address!} />],
                    ],
                    statement: 'Only available funds can be withdrawn. Locked funds stay with their plan.',
                  })
                }
              />
            </Card>
          </div>

          <Card title={`Locked by plans (${locking.length})`}>
            {locking.length === 0 ? (
              <Empty title="Nothing is locked for this wallet." />
            ) : (
              <ul className="plan-list">
                {locking.map((p) => {
                  const i = p.members.indexOf(w.address!)
                  const past = now >= p.expiresAt
                  return (
                    <li key={p.hash} className="plan-row">
                      <div className="plan-row__top">
                        <StatusBadge status={p.status} />
                        <Amount units={p.reserved[i]} />
                        <Link to={`/settlements/${p.hash}`} className="mono">
                          {p.hash.slice(0, 12)}…
                        </Link>
                        <span className="muted">deadline {relative(p.expiresAt)}</span>
                      </div>
                      {past && (
                        <button
                          className="btn btn--ghost btn--sm"
                          disabled={!!writeBlock}
                          onClick={() =>
                            tx.run({
                              title: 'Expire plan',
                              method: 'expire',
                              args: [sc.bytes32(p.hash)],
                              summary: [['Plan', <span className="mono break">{p.hash}</span>]],
                              statement: 'The deadline passed. Expiring releases every reservation in this plan back to available.',
                            })
                          }
                        >
                          Expire and release
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  )
}
