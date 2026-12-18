# Reference solver material

Local, off-chain material for the reference solver ([`solver.py`](../../solver.py) at the repository root). CI runs [`test_solver.py`](../../test_solver.py) from the root.

| File | What it is |
|---|---|
| `demo.json` | Five liquidity levels and one small case, with the expected (G, L) for each |
| `demo-results.jsonl` | `python3 solver.py` output on `demo.json`; the TypeScript solver test reproduces it exactly |
| `tests.log` | A local run of the three Python test methods |
| `compare.py` | Four settlement methods on the same inputs; writes CSV to stdout |
| `comparison.csv` | `python3 tools/reference/compare.py` output, shown on /benchmark |

Copies of `comparison.csv`, `demo.json`, `demo-results.jsonl` and `tests.log` are served from `apps/web/public/data/` (written by `scripts/publish-evidence.ts`).

The origin of this starter material and of `FlowNet_2.0_MVP.md` is TODO (human); see [HUMAN_TASKS.md](../../HUMAN_TASKS.md).
