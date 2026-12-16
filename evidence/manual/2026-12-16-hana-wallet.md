# F09b: signing through the web app with a real wallet extension

Date: 2026-12-16 (UTC). Network: Stellar Testnet. App: local dev server (`main` plus the trustline button committed with this file)
(Stellar Wallets Kit 2.8.0), wallet: **Hana Wallet** browser extension, account
`GCJSDRZHZXI4JEWKO5X3DBI47GUWS5FVTKFHFPCVAGTNXK3OXROWNTNI` (project owner's
own Testnet account; not a demo key).

| Step | Signed by | Transaction | Result |
|---|---|---|---|
| Add FUSD trustline from /vault ("Add FUSD trustline") | Hana, via the app | [`a11e7ba5558145982c7ea4f7eaa027a95d616fea1339afe85faa6e22de4edd03`](https://stellar.expert/explorer/testnet/tx/a11e7ba5558145982c7ea4f7eaa027a95d616fea1339afe85faa6e22de4edd03) | SUCCESS, 03:02:38Z |
| Send 20 FUSD to the account | fn-issuer, Stellar CLI (not the app) | [`a0b91569656bac7db069011e28f6411b6ef2735d7cc305cb66e75d7a10af8c2e`](https://stellar.expert/explorer/testnet/tx/a0b91569656bac7db069011e28f6411b6ef2735d7cc305cb66e75d7a10af8c2e) | SUCCESS, 03:03:13Z |
| Deposit 1 FUSD from /vault | Hana, via the app | [`bfa4695f38e804acdab84ee0d861913570f73703cbcbac08d70cb8df91151bb2`](https://stellar.expert/explorer/testnet/tx/bfa4695f38e804acdab84ee0d861913570f73703cbcbac08d70cb8df91151bb2) | SUCCESS, 03:04:48Z, fee 0.0732822 XLM |

Checked afterwards:

- Contract `get_vault`: `{"available":"10000000","locked":"0"}` (1 FUSD).
- Horizon: FUSD 19.0000000 in the wallet.
- `deposited` event in the deposit transaction: owner = the account, amount 10000000.
- Indexer reconciliation (`node workers/indexer/index.ts`): PASS for this vault and the total liability (10000000).

Hana cannot report its network to the app, so the app's signature check
(`apps/web/src/app/signCheck.ts`) was the network guard here. The app showed
success only after the RPC confirmed each transaction.
