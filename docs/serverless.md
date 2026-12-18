# Serverless functions (`/api/*`)

The app reads the chain directly from the browser. A few helpers need a key that
must never reach the browser, so they run as Vercel functions built from
[`packages/server`](../packages/server). They exist only to make a Testnet
round possible with **one** wallet. They are optional: GitHub Pages and a plain
`vite build` have no `/api`, and the UI says so instead of failing.

Testnet only. Every function checks the network passphrase in
`config/testnet.json` **and** the one the RPC server reports before it signs
anything, and the signer refuses any other passphrase. See
[threat-model.md](threat-model.md) for what each function may and may not do.

| Endpoint | Method | What it does | Key it uses |
|---|---|---|---|
| `/api/health` | GET | Which helpers are on, whether a key is set (never the key), and the rate-limit store | none |
| `/api/faucet` | POST `{address}` | Friendbot XLM for a new account; then up to 50 FUSD from the test issuer once a trustline exists | `FLOWNET_ISSUER_SECRET` |
| `/api/counterparty` | POST `{action, …}` | Demo wallets B and C play the other companies: `seed` a sample cycle, `respond` to an invoice they owe, `approve` a plan after review. Never settle | `FLOWNET_DEMO_B_SECRET`, `FLOWNET_DEMO_C_SECRET` (and the issuer key to top B or C up if they must deposit) |
| `/api/audit` | GET | The last 50 audit entries (action, accounts, hashes; never keys or IPs) | none |

## Faucet

1. Account missing: asks [Friendbot](https://friendbot.stellar.org) for Testnet
   XLM. At most one Friendbot request per client IP every 10 minutes.
2. No FUSD trustline: answers `needs_trustline`. The user signs `changeTrust`
   in their own wallet (the button is in the faucet panel and on Vault).
3. Trustline present: the issuer pays `50 − balance` FUSD, so the faucet tops
   up to 50 and never above.

Rate limit: one top-up per address and one per client IP each hour (status 429
with the seconds to wait). Answers include the transaction hash and a
StellarExpert link.

## Demo counterparty

Lets one person with one wallet run a whole round. Round *n* for user U is the
canonical three-invoice cycle, with deterministic references
`FNDEMO-<16 chars of U>-R<n>-<leg>` so the browser, the server and a verifier
can find the invoices from U's address alone
([`packages/schema/src/demoRound.ts`](../packages/schema/src/demoRound.ts)):

| Leg | Invoice | Created by | Accepted by |
|---|---|---|---|
| UB | U owes B 10 | B (`seed`) | U, in their wallet |
| BC | B owes C 8 | C (`seed`) | B (`seed`) |
| CU | C owes U 7 | U, in their wallet | C (`respond`) |

A round whose UB invoice is paid, rejected or voided is finished; the next
`seed` starts round *n + 1*.

- `respond {invoice}`: B or C accepts a **Pending** invoice it owes, face at most
  20 FUSD. Anything else is refused and logged.
- `approve {plan}`: for each of B and C that is a member, `reviewPlan` checks:
  1. the hash recomputed from the plan's own fields equals the plan hash;
  2. lines are canonical and every invoice is current (version, Open or Partial,
     due, not locked by another plan, applied ≤ remaining, partial allowed);
  3. members and nets recomputed from the lines equal the stored ones;
  4. the same solver (`packages/schema/src/solver.ts`), run on the line invoices
     with each payer's own net as its budget, returns the same lines (`exact`),
     or clears the same total and gives this wallet the same net (`equivalent`);
  5. the wallet is a member, has not approved, and pays at most 20 FUSD net.

  If its net is a payment, it deposits the shortfall first (the issuer tops it
  up when its wallet is short). Approvals run one after the other, because the
  last one makes the plan Ready and locks the invoices.
- **Never** settles, cancels, withdraws or proposes: every signature passes
  through `send()`, which allows only `create_invoice`, `respond_invoice`,
  `deposit` and `approve` (test: `send() refuses every method outside …`).

Rate limits: `seed` once per address every 2 minutes and once per IP every
minute; `respond` and `approve` once per IP every 5 seconds and once per
invoice or plan every 30 seconds.

Scripted end-to-end check: `node scripts/one-wallet-round.ts` runs a fresh
keypair through faucet → seed → accept → bill C → deposit → propose → approve →
settle and writes [`evidence/ui-bot/`](../evidence/ui-bot/).

## Rate limits and audit log

With `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or the Vercel KV
names `KV_REST_API_URL` and `KV_REST_API_TOKEN`), limits and the audit list are
kept in Upstash Redis through its REST API (`SET key 1 NX EX <seconds>`).

Without them the store is memory inside one function instance. **Limit of this
fallback:** a cold start or a second instance forgets earlier requests, so the
limit is best effort only. `/api/health` reports which store is in use.

When `FLOWNET_AUDIT_DIR` is set (local runs), each audit entry is also appended
to `<dir>/<YYYY-MM-DD>.jsonl`. On Vercel the file system is read-only, so the
audit trail is the Redis list, shown on `/judge`.

## Environment variables

Listed with empty values in [`.env.example`](../.env.example). A person sets
the real values in Vercel → Settings → Environment Variables (see
[HUMAN_TASKS.md](../HUMAN_TASKS.md)). A key that does not match the expected
public key in `config/testnet.json` is refused.

## Build

`vercel.json` runs `npm run build -w apps/web && node scripts/build-vercel.ts`.
The script writes the [Build Output API v3](https://vercel.com/docs/build-output-api/v3)
layout in `.vercel/output`: the static app, one Node.js function per endpoint
(bundled with rolldown), and `config.json` with the routes (static files first,
then `/api/<name>`, then the SPA fallback).

Locally, `npm run dev` and `vite preview` serve the same handlers through a
Vite middleware, reading keys from the shell or a git-ignored `.env.local` at
the repository root.
