# Business model (draft, assumptions labelled)

Written for: judges and a future reviewer who asks how FlowNet could earn money.
This is a draft. Nothing here is a measured result. Every number is either a
cited source (see [market.md](market.md)) or marked **ASSUMPTION**.

## What FlowNet does today

FlowNet is a Stellar Testnet app. It nets invoices between companies that owe
each other and settles the net payments through a contract. It runs on Testnet
with a simulated test asset (FUSD). There is no Mainnet deployment, no real
stablecoin, and no real customer. The project is not audited.

## Who pays, in principle

| Payer | What they pay for | Status |
|---|---|---|
| Companies that net invoices | Per-netting fee, or a monthly seat fee | ASSUMPTION: no price has been tested |
| Accountants who manage several clients | Seat licence per client group | ASSUMPTION: no interview has been held |
| Integrators (ERP or CSV tools) | Revenue share on imported invoices | ASSUMPTION: no partner exists |

No pricing has been validated. The interview protocol in
[interviews.md](interviews.md) asks whether companies would pay and how much,
but **0 interviews have been conducted (TODO (human))**.

## Costs that depend on the chain

- Testnet fees are free for the demo; Mainnet fees are not. The fee per
  transaction on Mainnet must be checked on the day of any pilot. Nothing in
  this repository quotes a Mainnet fee.
- A Mainnet version would need a real stablecoin such as USDC (the Testnet
  USDC could not be obtained automatically), an independent audit, and business
  verification (KYB). These are costs with no figure here.

## Revenue model to test first

1. A per-netting fee on the net amount settled, with a floor. ASSUMPTION.
2. A seat fee for accountants who run several client groups. ASSUMPTION.

Test one of these before building the other. A test is a pilot with three
companies that owe each other in the same period, as described in
[interviews.md](interviews.md).

## Fee formula per settled plan (ASSUMPTION)

Let G be the value a settled plan clears (the sum of its applied lines). A
candidate fee is:

    fee = max(F_min, r × G)

- r is a percentage of cleared value. **ASSUMPTION: r and F_min are not tested.**
- F_min is a floor per plan, so small plans still cover their network cost.

Worked example, arithmetic only and not a price: the canonical Testnet plan
clears 23 FUSD (see [evidence](../evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/manifest.json)).
With r = 0.5% and F_min = 0.10 FUSD, the fee would be max(0.10, 0.115) = 0.115
FUSD. The same formula on a plan that clears 4 FUSD gives max(0.10, 0.02) = 0.10
FUSD. Both numbers depend on the assumptions above and on no quote.

The chain fee (the network fee paid in XLM per transaction) is separate and is
not part of this formula. On Testnet it is free; on Mainnet it is not, and it
must be checked on the day.

## Mainnet roadmap (gates, in order)

Each step is a gate. The next one does not start until the one before has its
evidence.

1. **Stablecoin.** Replace FUSD with a real stablecoin. USDC and EURC are the
   candidates. The issuer, the Stellar asset code and the trustline must be
   checked on the day, because issuers can change them. Status: not started.
   Testnet USDC could not be obtained automatically (see
   [../README.md](../README.md)).
2. **Independent audit** of the contract and the web app. Status: not started.
   **No quote exists and no audit has been done. The project is not audited.**
3. **Business verification (KYB)** for the operating company and its signers.
   Status: not started. Cost: no quote.
4. **Mainnet deployment** with the contract limits unchanged, a capped amount
   per plan, and monitoring of the indexer. Status: not started.

Each gate has a cost that this repository does not estimate. Anything written as
a number later must cite a quote or be marked ASSUMPTION again.

## What would change this plan

- If interviews show that companies already net in their ERP, the fee has to
  be lower or paid by the ERP vendor.
- If the planner's gain over pairwise netting is small in real data, the fee
  must be based on the setup work instead. The benchmark in
  [benchmark-planner.md](benchmark-planner.md) measures the planner on
  synthetic networks only, not on real invoices.

## Not claimed

- No revenue, user count, or market size is claimed beyond the sources in
  [market.md](market.md).
- No Stellar sponsorship or partnership is implied.
