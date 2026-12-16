# Security policy

## Status

FlowNet is a **testnet prototype**. It is deployed on Stellar **Testnet** only,
has **not been audited**, and must not be used with real money. There is no
Mainnet deployment. Testnet runs use FUSD, a simulated test asset with no value.

## What the code promises, and what it does not

- The web app never receives a secret key or seed phrase. Signing happens in the user's
  wallet through Stellar Wallets Kit. Each returned signature is checked against the
  Testnet hash of the exact transaction the user reviewed, before anything is sent
  ([signCheck.ts](apps/web/src/app/signCheck.ts)).
- Scripts use local Testnet demo keys from the Stellar CLI keystore. Those keys are
  never committed. Do not reuse them for anything else.
- The contract has no admin key and no upgrade path. Its behaviour is covered by
  28 Rust tests and golden hash vectors. Those tests are not a security audit.
- Document contents never leave the user's machine. Only a salted commitment is stored
  on chain.

## Known limitations

See [docs/limitations.md](docs/limitations.md). In particular: no independent review,
no formal verification, and no monitoring.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

- Preferred: GitHub private vulnerability reporting (Security tab → "Report a
  vulnerability") on the repository.
- TODO (human): add a monitored contact address here before the public launch.

Include the commit hash, the steps to reproduce, and what you expected to happen.
Testnet funds and keys only: please do not test against anyone else's wallet.
