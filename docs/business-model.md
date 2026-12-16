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
