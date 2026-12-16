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

## 2. Three full Testnet runs with demo wallets A–E

- Make sure the Stellar CLI keystore holds the demo keys `fn-*` on this machine.
  Never paste keys into chat or commit them.
- Run `npm run testnet:all` three times (runs 3 × 6 scenarios plus publish).
- Check that each run writes a bundle under `evidence/` and that
  `npm run verify:offline` passes.
- Commit the new evidence bundles and the logs, not the keystore.

Evidence: `TODO (human)` — run folders: ______

Note: the committed evidence has 7 runs of 6 scenarios, not 3 runs of 10. Keep
the status in `docs/status.json` (W6) at PARTIAL until the runs above exist.

## 3. Full UI lifecycle with two or three real wallets

- On the live app (https://flownet-alpha.vercel.app), use Hana and a second
  Testnet wallet (Varial, xBull or Lobstr).
- Run create → accept → deposit → propose → approve → settle through the UI.
  Use test FUSD only. Do not use a wallet that holds real funds.
- Export the evidence bundle from the app to `evidence/ui/` and run
  `npm run verify` on it. Record the output.

Evidence: `TODO (human)` — bundle path and verifier output: ______

Note: the app does not yet write a `signed_via: "web-ui"` bundle. That is open
engineering work (see Stage B2 in the status file), not a human task.

## 4. Demo video

- Record a 2–3 minute screen capture of the flow in item 3.
- Upload it, then set `demo_video_url` in `config/testnet.json` (the key exists
  with an empty value). Do not change any existing key in that file.

Evidence: `TODO (human)` — video link: ______

## 5. MCP smoke test and client check

- Run `npm run mcp` and connect a client (Claude Desktop or another MCP client)
  over stdio.
- Save the client log to `evidence/mcp/` and note the client version. Do not
  paste tokens or keys into the log.

Evidence: `TODO (human)` — log file: ______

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
