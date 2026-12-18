# Human tasks

Work only a person can do. The agent cannot run these: they need a logged-in
account, a wallet on a phone or browser, a camera, or real people. Each item is
`TODO (human)` until its evidence exists. Do not mark one done from a plan or a
promise; add the evidence file or link first.

Status of each item is also tracked in [docs/status.json](docs/status.json).

## 1. Vercel Git integration and green CI

- Open the Vercel project `flownet` and connect it to the GitHub repository
  `longbds0108/FlowNet` (branch `main`) under Settings → Git.
- Check that a push to `main` builds the same production bundle as
  `npm run build`.
- Open the GitHub Actions tab and confirm the `ci.yml` run on `main` is green.
  Paste the run link into the evidence section of this file when done.

Evidence: `TODO (human)` — Actions run link: ______

## 1b. Vercel environment variables for the Testnet helpers

The functions in `packages/server` (see [docs/serverless.md](docs/serverless.md))
need keys that only a person may place. Set them in Vercel → Project `flownet` →
Settings → Environment Variables, for Production and Preview. Names are in
[`.env.example`](.env.example). Testnet keys only; never paste them into chat,
an issue, a commit or a log.

- `FLOWNET_ISSUER_SECRET`: the FUSD test issuer (`stellar keys secret fn-issuer`).
- `FLOWNET_DEMO_B_SECRET`, `FLOWNET_DEMO_C_SECRET`: demo wallets B and C
  (`fn-b`, `fn-c`), used by the demo counterparty.
- Optional but recommended: add the Upstash Redis (or Vercel KV) integration so
  `UPSTASH_REDIS_REST_URL`/`_TOKEN` or `KV_REST_API_URL`/`_TOKEN` exist. Without
  it, rate limits are per instance only.
- Redeploy, then open `https://flownet-alpha.vercel.app/api/health` and check
  that `issuer_key` is `true` and `rate_store` is `upstash`.

Evidence: `TODO (human)` — `/api/health` output (contains no keys): ______

## 2. Three full Testnet runs with demo wallets A–E

- Make sure the Stellar CLI keystore holds the demo keys `fn-*` on this machine.
  Never paste keys into chat or commit them.
- Run `npm run testnet:all` three times. Each run is T06 (read-only) plus the six
  demo scenarios; T20 (offline) runs once first. This sends Testnet transactions.
- Check that each run writes a bundle under `evidence/` and that
  `npm run verify:offline` passes.
- Commit the new evidence bundles and the logs, not the keystore.

Evidence: `TODO (human)` — run folders: ______

Note: the committed evidence has 7 runs of 6 scenarios, not 3 runs of 7 steps.
Keep the status in `docs/status.json` (W6) at PARTIAL until the runs above exist.

## 3. Full UI lifecycle with two or three real wallets

- On the live app (https://flownet-alpha.vercel.app), use Hana and a second
  Testnet wallet (Varial, xBull or Lobstr).
- Run create → accept → deposit → propose → approve → settle through the UI.
  Use test FUSD only. Do not use a wallet that holds real funds.
- Click "Export evidence bundle" on the settled plan. The export is one file
  named `flownet-ui-bundle-<hash>.json`. It works only in the browser that sent
  Settle, because the state before settlement is kept there.
- Move the file to `evidence/ui/`, set `share` to `public` by re-exporting with
  "Mark as public" ticked, then run `npm run verify -- evidence/ui/<file>` and
  `npm run verify:offline`. Record the output.

Evidence: `TODO (human)` — bundle path and verifier output: ______

The export code, the verifier and the UI-runs section are built and tested
offline. What is missing is the live run in this item.

## 4. Demo video

- Record a 2–3 minute screen capture of the flow in item 3.
- Upload it, then set `demo_video_url` in `config/testnet.json` (the key exists
  with an empty value). Do not change any existing key in that file.

Evidence: `TODO (human)` — video link: ______

## 5. MCP client check (Claude Desktop or Cursor)

- `npm run mcp:smoke` already runs the eight tools with a real MCP client over
  stdio against Testnet; its log is in `evidence/mcp/`.
- Connect Claude Desktop or Cursor to `npm run mcp` (see [docs/mcp.md](docs/mcp.md))
  and ask it to run `plan_network`, `explain_plan` and `watch_plan` on the
  canonical plan.
- Save the client log to `evidence/mcp/` and note the client version. Do not
  paste tokens or keys into the log.

Evidence: `TODO (human)` — client log file and version: ______

## 5b. Check the accounting CSV presets against real exports

- Export an A/R aging detail from QuickBooks Online and an Aged Receivables
  Detail from Xero, using only test data. Also export A/P once for each.
- Compare the header row with `packages/schema/src/accountingCsv.ts`. Change the
  aliases if they differ. Only then set `verified: true` for that preset.
- A MISA preset is not in the repository because no public layout was found.
  Export a MISA sample with test data and add a preset the same way.

Evidence: `TODO (human)` — exported headers checked: ______

## 6. Interviews with three to five SMEs or accountants

- Use the script in [docs/interviews.md](docs/interviews.md) and the summary
  form in [docs/interview-summary-template.md](docs/interview-summary-template.md).
- Ask for consent before recording anything. Store notes without names, and
  record only an anonymous ID.
- Do not fill in the results before the interviews happen.

Evidence: `TODO (human)` — number of interviews held: 0

## 7. Origin of the source documents

- Document where `FlowNet_2.0_MVP.md` and `solver.py` came from: who wrote
  them, when, and under what licence. Add a short note in `docs/` and link it
  from the README.

Evidence: `TODO (human)` — note file: ______

## 8. DoraHacks submission

- Submit on DoraHacks before **03:00 on 30/12/2026 (Vietnam time)**.
- Check the submission text against the claims on the `/judge` page: no
  "audited", no "sponsored by Stellar", FUSD labelled as a simulated test asset.

Evidence: `TODO (human)` — submission link: ______
