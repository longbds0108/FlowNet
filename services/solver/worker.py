"""Solver worker: JSON on stdin -> JSON on stdout. Wraps the reference solver.py.

Input:  {"invoices": [[debtor, creditor, "remaining_units"], ...], "funds": {"<wallet>": "units"}}
Output: {"solver_version", "cleared", "net_funding", "applied", "residual", "net_debit"}
All amounts are decimal strings of integer 10^-7 units (no floats, spec §7.2).
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from solver import solve  # noqa: E402

SOLVER_VERSION = "reference-1 (solver.py, Bellman-Ford negative-cycle cancelling, 10000 iteration cap)"


def main():
    req = json.load(sys.stdin)
    rows = [(d, c, int(a)) for d, c, a in req["invoices"]]
    funds = {k: int(v) for k, v in req["funds"].items()}
    res = solve(rows, funds)
    json.dump(
        {
            "solver_version": SOLVER_VERSION,
            "cleared": str(res["cleared"]),
            "net_funding": str(res["net_funding"]),
            "applied": [str(x) for x in res["applied"]],
            "residual": [str(x) for x in res["residual"]],
            "net_debit": {k: str(v) for k, v in res["net_debit"].items()},
        },
        sys.stdout,
    )


if __name__ == "__main__":
    main()
