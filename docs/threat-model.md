# Threat model: serverless functions

Scope: the Vercel functions in [`packages/server`](../packages/server)
(see [serverless.md](serverless.md)). The Soroban contract, the browser app and
the user's wallet are covered by [limitations.md](limitations.md) and
[architecture.md](architecture.md). This project is a Testnet prototype and has
not been audited.

## Assets

| Asset | Where it lives | Worth |
|---|---|---|
| FUSD test issuer key | Vercel env `FLOWNET_ISSUER_SECRET` | Can mint FUSD, a simulated test asset with no value. Loss means anyone can mint test FUSD and spoil demo balances |
| Demo wallet B and C keys | Vercel env `FLOWNET_DEMO_B_SECRET`, `FLOWNET_DEMO_C_SECRET` | Testnet XLM and FUSD only. Loss means someone can act as B or C in FlowNet plans |
| Rate-limit and audit store | Upstash Redis (optional) | Integrity of the limits and of the audit list shown on `/judge` |

No user key ever reaches a function. Users sign in their own wallet.

## Rules the code enforces

1. **Testnet only.** Before any signature, `assertTestnet` checks the
   passphrase in `config/testnet.json` and the one returned by the RPC
   `getNetwork` call. The signer (`actorFromEnv`) refuses any other passphrase.
   Tests: `assertTestnet refuses a Mainnet passphrase…`, `a key is used only if…`.
2. **Only known accounts.** A key is accepted only if its public key equals the
   expected account in `config/testnet.json` (issuer, demo B, demo C). A wrong or
   foreign key stops the function with an error that names the variable, not
   the value.
3. **Keys never leave the env.** Answers, errors and audit entries carry
   account IDs and hashes only. Test: `the HTTP handler … never echoes the env`.
   Error handler returns only `error.message`; no stack traces.
4. **Fixed operations.** The faucet builds one Payment of FUSD from the issuer
   to the address in the request, for at most `50 − balance`. It cannot send
   XLM, change trustlines of others, or call the contract.
5. **Rate limits.** One faucet top-up per address and per client IP each hour;
   one Friendbot request per IP every 10 minutes. Store: Upstash when set,
   memory otherwise (see the limit below).
6. **Small bodies.** Request bodies over 64 KB are refused (413).
7. **Kill switch.** `FAUCET_ENABLED=false` or `COUNTERPARTY_ENABLED=false`
   turns a helper off without a code change (env change and redeploy in Vercel).
8. **Counterparty allow-list.** B and C sign only `create_invoice` (the fixed
   demo legs), `respond_invoice` (accept, face ≤ 20 FUSD, they are the debtor),
   `deposit` (only the shortfall of an approved net payment) and `approve`
   (only after `reviewPlan` passes). `send()` refuses every other method, so
   they can never settle, cancel, withdraw, propose or transfer.
   Tests: `counterparty.test.ts`, `demoRound.test.ts`.

## Threats and answers

| Threat | Answer | Residual risk |
|---|---|---|
| Drain the faucet with many addresses | Per-IP hourly limit; amount is capped at 50 per address; FUSD has no value | Many IPs (botnet) can still mint test FUSD; acceptable on Testnet |
| Spoofed `x-forwarded-for` to dodge the IP limit | On Vercel the platform sets `x-forwarded-for`; the first entry is used | Off Vercel (self-hosting) the header can be forged; the per-address limit still holds |
| Memory store forgets limits on cold start | Documented; `/api/health` shows `rate_store` | Without Upstash, limits are best effort |
| Key leak through logs | Code never logs keys; env values are never part of a response | A person pasting keys elsewhere; covered by HUMAN_TASKS and the secret scan in CI |
| Replay or sequence clash from parallel requests | `serial()` queues signatures per key inside an instance; failed submits are reported, not retried blindly | Two instances may clash on a sequence number; the second request fails and can be retried |
| Function used against Mainnet by a config edit | Passphrase checked against config and RPC; Mainnet is never configured | None known |
| Trick B or C into approving a plan that is bad for them | `reviewPlan` recomputes the hash, the nets and the solver result from the invoices on chain; net payment capped at 20 FUSD | A plan where B pays its own real debt (up to 20) passes, which is the intended behaviour |
| Fill B and C with invoices so the app's groups grow | `respond` accepts only Pending invoices up to 20 FUSD, rate limited; `seed` creates new invoices only when the previous round is closed | Many IPs could still add small invoices that B or C owe; the wizard proposes only the round's three invoices, so it is not blocked |
| Race between two approvals | Approvals run one after the other inside a request; a per-plan slot blocks a second request for 30 s | A user approving at the same moment can make one transaction fail; retrying works |
| Abuse of `/api/audit` | Read-only, last 50 entries, no IPs or keys stored | Reveals demo activity, which is public on chain anyway |

## Out of scope

- Denial of service against Vercel or the RPC providers.
- Compromise of the Vercel account or the GitHub repository.
- Any Mainnet use. The project has no Mainnet configuration.
