"""Reference only. Integer units, one asset, divisible invoices, no network."""
import json, sys
from pathlib import Path

def check(rows, funds, x):
    if not rows or len(rows)!=len(x): raise ValueError('shape')
    bal={k:0 for k in funds}
    if any(type(v)!=int or v<0 for v in funds.values()): raise ValueError('funds')
    for (a,b,m),t in zip(rows,x):
        if a==b or type(m)!=int or m<=0 or type(t)!=int or not 0<=t<=m: raise ValueError('edge')
        bal[a]+=t
        bal[b]-=t
    if any(v>funds[k] for k,v in bal.items()): raise ValueError('insufficient')
    return sum(x),sum(max(v,0) for v in bal.values()),bal

def solve(rows,funds):
    check(rows,funds,[0]*len(rows))
    # Cost of one extra invoice unit dominates any possible net funding saving.
    M=1+sum(funds.values())
    hub=None
    nodes=sorted(funds)+[hub]
    edges=[(a,b,c,-M) for a,b,c in rows]
    for k in sorted(funds):
        edges.extend([(hub,k,funds[k],1),(k,hub,sum(r[2] for r in rows),0)])
    f=[0]*len(edges)
    for iteration in range(10000):
        arcs=[]
        for i,(a,b,c,w) in enumerate(edges):
            if f[i]<c: arcs.append((a,b,c-f[i],w,i,1))
            if f[i]>0: arcs.append((b,a,f[i],-w,i,-1))
        d=dict.fromkeys(nodes,0)
        parent={}
        for _ in nodes:
            last=False
            for arc in arcs:
                a,b,_,w,_,_=arc
                if d[a]+w<d[b]:
                    d[b]=d[a]+w
                    parent[b]=arc
                    last=True
                    v=b
            if not last: break
        if not last: break
        for _ in nodes: v=parent[v][0]
        start=v
        cycle=[]
        while True:
            cycle.append(parent[v])
            v=parent[v][0]
            if v==start: break
        delta=min(a[2] for a in cycle)
        for _,_,_,_,i,s in cycle: f[i]+=s*delta
    else: raise RuntimeError('iteration limit; no result certified')
    x=f[:len(rows)]
    gross,net,bal=check(rows,funds,x)
    return dict(cleared=gross,net_funding=net,net_debit=bal,applied=x,
                residual=[r[2]-t for r,t in zip(rows,x)])

if __name__=='__main__':
    data=json.loads(Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).parent/'tools/reference/demo.json').read_text())
    for case in data:
        print(json.dumps(dict(case=case['id'],**solve(case['invoices'],case['funds']))))
