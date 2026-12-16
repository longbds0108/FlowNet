# Deploying your own copy on Testnet

These are the commands used for the deployment in
[config/testnet.json](../config/testnet.json) (Stellar CLI 30.0.1, protocol 30).

Keys are created in the Stellar CLI keystore and never written to the
repository. Use them only on Testnet.

```bash
# 1. Test identities, funded by Friendbot
for n in fn-deployer fn-issuer fn-a fn-b fn-c fn-d fn-e; do
  stellar keys generate $n --network testnet --fund
done

# 2. A test asset and its Stellar Asset Contract
ASSET="FUSD:$(stellar keys address fn-issuer)"
stellar contract asset deploy --asset "$ASSET" --source fn-deployer --network testnet --alias fn-fusd

# 3. Trustlines and starting balances (amount in units of 10^-7)
for n in fn-a fn-b fn-c fn-d fn-e; do
  stellar tx new change-trust --source $n --line "$ASSET" --limit 10000000000 --network testnet
  stellar tx new payment --source fn-issuer --destination $(stellar keys address $n) \
    --asset "$ASSET" --amount 200000000 --network testnet
done

# 4. Build and deploy the contract (constructor: token + limits, no admin)
stellar contract build
SAC=$(stellar contract alias show fn-fusd --network testnet)
stellar contract deploy --wasm target/wasm32v1-none/release/flownet.wasm \
  --source fn-deployer --network testnet --alias flownet -- \
  --token $SAC \
  --limits '{"max_members":4,"max_lines":6,"max_receivers":3,"max_amount":"10000000000000","min_window":300,"max_window":86400}'
```

Then update `config/testnet.json` with your values:

- `flownet_contract_id` and `expected_sac_id`
- `asset.issuer`
- `deploy_tx`, `start_ledger` and `deployment_epoch`
- `wasm_sha256`: `shasum -a 256 target/wasm32v1-none/release/flownet.wasm`
- `demo_wallets` and `reader_account`: public keys only

Then run:

```bash
node scripts/preflight.ts                  # RPC health, passphrase, protocol, asset/SAC match
node scripts/run-demo.ts canonical         # also: zero | full | t27 | cancel | expire
node scripts/publish-evidence.ts           # verify every bundle, copy them to the web app
workers/indexer/t21.sh                     # indexer restart test
```

`run-demo.ts` reads each `fn-*` secret from the Stellar CLI keystore at run time
and keeps it in memory only. Bundles hold public data only: no key, salt or
document is written to them.

## Getting stuck funds back without the app (T19)

```bash
node scripts/cancel.ts   --plan <hash> --as fn-a     # a member cancels before settle
node scripts/expire.ts   --plan <hash>               # anyone, at or after the deadline
node scripts/withdraw.ts --as fn-a [--amount 1.5]    # owner withdraws available funds
```
