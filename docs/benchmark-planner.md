# Planner benchmark

Generated 2026-12-16T15:28:38.995Z by `scripts/benchmark-planner.ts`. Seeded synthetic networks (seed = size × 1000 + index), 20 per size.

Machine: Apple M1, 8 cores, darwin arm64, Node v24.18.0.

**What the numbers mean.** The bound is the exact solver run once on the whole network with no contract limits. Any set of plans is a feasible solution of that problem, so G / bound can never be above 1. A value below 1 is the cost of the contract limits (4 wallets, 6 lines per plan) and of the choice of plans. The bound is not the cost of an optimal split, which this benchmark does not compute. The MILP column uses search: 'milp' (MILP-proposed member sets for the best-connected seeds, each solved exactly); it is compared to the greedy column on the same networks. 'MILP better / worse' counts networks where its total G is higher or lower. Lower happens because plans are chosen one at a time: a larger first plan can leave less for later plans, so the first plan is never worse but the total can be.

| Wallets | Networks | Invoices (mean) | Greedy plans (mean) | Greedy G / bound (mean) | Greedy G / bound (min) | Greedy at 100% | MILP G / bound (mean) | MILP better / worse | Greedy time p50 / p95 (ms) | MILP time p50 / p95 (ms) | Bound time p50 / p95 (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 20 | 18.4 | 2.2 | 0.802 | 0.247 | 5 | 0.803 | 2 / 0 | 1.7 / 5.2 | 10.5 / 51.5 | 0.2 / 0.6 |
| 25 | 20 | 48.1 | 5.8 | 0.506 | 0.211 | 0 | 0.525 | 13 / 2 | 7.5 / 11.8 | 32.6 / 43.3 | 1.7 / 4.7 |
| 50 | 20 | 98.3 | 9.8 | 0.295 | 0.155 | 0 | 0.311 | 18 / 0 | 21.9 / 33.1 | 67.3 / 89.7 | 10.2 / 13.5 |
| 100 | 20 | 198.2 | 17.9 | 0.242 | 0.167 | 0 | 0.249 | 12 / 2 | 98 / 133.5 | 162.3 / 233.3 | 87.3 / 125.6 |

Times are wall-clock milliseconds in this run. They are not a claim about other machines or browsers.

Reproduce: `node scripts/benchmark-planner.ts`. Raw rows are in `docs/benchmark-planner.json`.
