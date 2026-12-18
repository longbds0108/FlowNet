"""Illustrative local comparison. Cases are indivisible in time but amounts divisible."""
import csv,sys,json
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]))  # solver.py stays at the repository root
from solver import solve,check
def direct(rows,funds,bilateral=False):
    cash=funds.copy()
    x=[0]*len(rows)
    if bilateral:
        for i,(a,b,m) in enumerate(rows):
            for j,(u,v,n) in enumerate(rows):
                if a==v and b==u:
                    t=min(m-x[i],n-x[j])
                    x[i]+=t
                    x[j]+=t
    paid=0
    # Apply in input order. Reuse received cash immediately, until no payment is possible.
    while True:
        moved=0
        for i,(a,b,m) in enumerate(rows):
            t=min(cash[a],m-x[i])
            cash[a]-=t
            cash[b]+=t
            x[i]+=t
            moved+=t
        paid+=moved
        if not moved: break
    return x,paid
out=csv.writer(sys.stdout)
out.writerow(['case','method','cleared','residual','net_debit_total','payment_volume_excluding_deposits'])
for c in json.load(open(HERE/'demo.json')):
    rows,funds=c['invoices'],c['funds']
    full=[m for a,b,m in rows]
    try: check(rows,funds,full)
    except ValueError: full=[0]*len(rows)
    adaptive=solve(rows,funds)
    for name,(x,pay) in [('sequential',direct(rows,funds)),('bilateral_then_sequential',direct(rows,funds,True)),('all_or_nothing',(full,None)),('adaptive',(adaptive['applied'],None))]:
        g,n,b=check(rows,funds,x)
        out.writerow([c['id'],name,g,sum(m for a,b,m in rows)-g,n,n if pay is None else pay])
