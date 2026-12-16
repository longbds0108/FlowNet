# Planner benchmark

Generated 2026-12-16T14:23:40.243Z by `scripts/benchmark-planner.ts`. Seeded synthetic networks (seed = size × 1000 + index), 20 per size.

Machine: Apple M1, 8 cores, darwin arm64, Node v24.18.0.

**What the numbers mean.** The bound is the exact solver run once on the whole network with no contract limits. Any set of plans is a feasible solution of that problem, so G / bound can never be above 1. A value below 1 is the cost of the contract limits (4 wallets, 6 lines per plan) and of the greedy choice. The bound is not the cost of an optimal split, which this benchmark does not compute.

| Wallets | Networks | Invoices (mean) | Plans (mean) | G / bound (mean) | G / bound (min) | Networks at 100% | Plan time p50 / p95 (ms) | Bound time p50 / p95 (ms) |
|---|---|---|---|---|---|---|---|---|
| 10 | 20 | 18.4 | 2.2 | 0.802 | 0.247 | 5 | 1.9 / 5 | 0.2 / 0.6 |
| 25 | 20 | 48.1 | 5.8 | 0.506 | 0.211 | 0 | 8 / 12.7 | 2.2 / 4.7 |
| 50 | 20 | 98.3 | 9.8 | 0.295 | 0.155 | 0 | 24.4 / 38.8 | 10.3 / 26.5 |
| 100 | 20 | 198.2 | 17.9 | 0.242 | 0.167 | 0 | 99.1 / 134 | 80.9 / 117.4 |

Times are wall-clock milliseconds in this run. They are not a claim about other machines or browsers.

Reproduce: `node scripts/benchmark-planner.ts`. Raw rows are in `docs/benchmark-planner.json`.
