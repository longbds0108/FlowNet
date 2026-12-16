/** Typed FlowNet calls over RPC with a log of every real transaction and every simulation rejection. */
import { Asset, rpc, xdr } from '@stellar/stellar-sdk'
import {
  decode,
  invoiceFromNative,
  planFromNative,
  prepare,
  read,
  receiptFromNative,
  sc,
  server,
  SimulationFailed,
  submit,
  vaultFromNative,
  type ChainConfig,
  type InvoiceView,
  type PlanLine,
  type PlanView,
  type ReceiptView,
  type VaultView,
} from '@flownet/schema'

import type { Actor, Deployment } from './env.ts'

export interface TxRecord {
  label: string
  method: string
  actor: string
  hash: string
  status: string
  ledger: number | null
  created_at: number | null
  fee_charged: string | null
  min_resource_fee: string
  fee_bid: string
}

export interface Rejection {
  label: string
  method: string
  actor: string
  stage: 'simulation'
  error: string
  code: number | null
  note: string
}

export class FlowNet {
  readonly cfg: ChainConfig
  readonly d: Deployment
  readonly txs: TxRecord[] = []
  readonly rejections: Rejection[] = []
  private readonly reader: string

  constructor(d: Deployment, cfg: ChainConfig, readerAddress: string) {
    this.d = d
    this.cfg = cfg
    this.reader = readerAddress
  }

  /** Simulate, sign with the actor's test key, send, and wait for the network. */
  async call(who: Actor, method: string, args: xdr.ScVal[], label = method): Promise<xdr.ScVal | undefined> {
    const p = await prepare(this.cfg, who.address, method, args)
    const res = await submit(this.cfg, p, who.sign)
    this.txs.push({
      label,
      method,
      actor: who.name,
      hash: res.hash,
      status: res.status,
      ledger: res.ledger,
      created_at: res.createdAt,
      fee_charged: res.feeCharged,
      min_resource_fee: p.minResourceFee,
      fee_bid: p.fee,
    })
    const tag = res.status === 'SUCCESS' ? 'ok ' : res.status
    console.log(`  ${tag} ${label.padEnd(34)} ${res.hash.slice(0, 16)}… ledger ${res.ledger ?? '?'}`)
    if (res.status !== 'SUCCESS') throw new Error(`${label}: ${res.status} (${res.hash})`)
    return res.returnValue
  }

  /**
   * Expect the contract to refuse. Only simulates: no transaction is sent and
   * no hash exists for a call blocked before sending (spec §12).
   */
  async expectRejected(who: Actor, method: string, args: xdr.ScVal[], expected: string, label = method) {
    try {
      await prepare(this.cfg, who.address, method, args)
    } catch (e) {
      if (e instanceof SimulationFailed) {
        const ok = e.message.startsWith(expected)
        this.rejections.push({
          label,
          method,
          actor: who.name,
          stage: 'simulation',
          error: e.message,
          code: e.code,
          note: ok ? 'rejected as expected; nothing was submitted' : `UNEXPECTED: wanted ${expected}`,
        })
        console.log(`  ${ok ? 'ok ' : 'BAD'} ${label.padEnd(34)} refused in simulation: ${e.message.split(':')[0]}`)
        if (!ok) throw new Error(`${label}: expected ${expected}, got ${e.message}`)
        return
      }
      throw e
    }
    throw new Error(`${label}: expected rejection ${expected} but simulation succeeded`)
  }

  private async view(method: string, args: xdr.ScVal[]) {
    return decode(await read(this.cfg, this.reader, method, args))
  }

  async invoice(id: string): Promise<InvoiceView | null> {
    const n = await this.view('get_invoice', [sc.bytes32(id)])
    return n == null ? null : invoiceFromNative(id, n as Record<string, unknown>)
  }

  async plan(hash: string): Promise<PlanView | null> {
    const n = await this.view('get_plan', [sc.bytes32(hash)])
    return n == null ? null : planFromNative(hash, n as Record<string, unknown>)
  }

  async receipt(hash: string): Promise<ReceiptView | null> {
    const n = await this.view('get_receipt', [sc.bytes32(hash)])
    return n == null ? null : receiptFromNative(n as Record<string, unknown>)
  }

  async vault(owner: string): Promise<VaultView> {
    return vaultFromNative((await this.view('get_vault', [sc.address(owner)])) as Record<string, unknown>)
  }

  async liability(): Promise<bigint> {
    return BigInt((await this.view('get_liability', [])) as bigint)
  }

  async surplus(): Promise<bigint> {
    return BigInt((await this.view('get_surplus', [])) as bigint)
  }

  async config(): Promise<Record<string, unknown>> {
    return (await this.view('get_config', [])) as Record<string, unknown>
  }

  async onchainInvoiceId(creditor: string, debtor: string, refDigest: string): Promise<string> {
    const v = (await this.view('invoice_id', [sc.address(creditor), sc.address(debtor), sc.bytes32(refDigest)])) as Uint8Array
    return Buffer.from(v).toString('hex')
  }

  async onchainPlanHash(proposer: string, nonce: string, lines: PlanLine[], expiresAt: bigint): Promise<string> {
    const v = (await this.view('plan_hash', [sc.address(proposer), sc.bytes32(nonce), sc.planLines(lines), sc.u64(expiresAt)])) as Uint8Array
    return Buffer.from(v).toString('hex')
  }

  /** SAC balance of any address, read through the token contract. */
  async tokenBalance(who: string): Promise<bigint> {
    const cfg = { ...this.cfg, contractId: this.d.expected_sac_id }
    return BigInt(decode(await read(cfg, this.reader, 'balance', [sc.address(who)])) as bigint)
  }

  /** Spec §3.1 step 3: derive the SAC from code + issuer and compare to config and contract. */
  async checkAsset(): Promise<string[]> {
    const problems: string[] = []
    const derived = new Asset(this.d.asset.code, this.d.asset.issuer).contractId(this.d.network_passphrase)
    if (derived !== this.d.expected_sac_id) problems.push(`SAC mismatch: derived ${derived}`)
    const cfg = await this.config()
    if (cfg.token !== this.d.expected_sac_id) problems.push(`contract token ${String(cfg.token)} != expected SAC`)
    const sacCfg = { ...this.cfg, contractId: this.d.expected_sac_id }
    const decimals = Number(decode(await read(sacCfg, this.reader, 'decimals', [])))
    if (decimals !== 7) problems.push(`decimals ${decimals} != 7`)
    const nid = Buffer.from(cfg.network_id as Uint8Array).toString('hex')
    if (nid !== this.d.network_id) problems.push(`network_id ${nid} != config`)
    return problems
  }

  /** Contract events between two ledgers (inclusive start), via getEvents. */
  async events(startLedger: number, endLedger?: number) {
    const s = server(this.cfg)
    const out: Record<string, unknown>[] = []
    let cursor: string | undefined
    for (let page = 0; page < 50; page++) {
      const req: rpc.Api.GetEventsRequest = cursor
        ? { filters: [{ type: 'contract', contractIds: [this.cfg.contractId] }], cursor, limit: 100 }
        : { filters: [{ type: 'contract', contractIds: [this.cfg.contractId] }], startLedger, limit: 100 }
      const r = await s.getEvents(req)
      for (const e of r.events) {
        if (endLedger !== undefined && e.ledger > endLedger) continue
        out.push({
          id: e.id,
          ledger: e.ledger,
          ledger_closed_at: e.ledgerClosedAt,
          tx_hash: e.txHash,
          topic: e.topic.map((t) => decode(t)),
          value: decode(e.value),
        })
      }
      if (r.events.length < 100) break
      cursor = r.cursor
    }
    return out
  }
}
