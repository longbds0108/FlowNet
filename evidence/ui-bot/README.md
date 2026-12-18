# One-wallet rounds with the demo counterparty

Each folder is one run of `node scripts/one-wallet-round.ts` on Stellar Testnet.
The run goes through the same handlers the `/api` functions use
(`packages/server`), with the issuer, B and C keys read from the local Stellar
CLI keystore into memory. The "user" is a fresh random Testnet keypair that
stands in for a judge's single wallet. These are scripted runs, not browser
runs; the browser run is a human task (HUMAN_TASKS.md, item 3).

- `round.json`: every step with its transaction hash, the plan, the receipt and
  the invoice states after settlement.
- `<date>.jsonl`: the audit log the helpers wrote (actions, public addresses,
  invoice ids, plan hashes and tx hashes; never keys or IPs).

| Run (UTC) | Result |
|---|---|
| `20261218T075608Z` | Stopped at the sample-cycle step: the server treated a missing invoice (`get_invoice` returns `None`) as an error. Fixed before the next run. Only the faucet entries exist. |
| `20261218T075647Z` | Full round. Plan `4e8438b4…131e` settled, 25 FUSD cleared, the user deposited 3. B and C approved after an exact solver match. |
