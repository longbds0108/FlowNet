from solver import solve,check
from itertools import product
from random import Random
import unittest,json
from pathlib import Path
class Tests(unittest.TestCase):
    def test_demo(self):
        for c in json.loads((Path(__file__).parent/'tools/reference/demo.json').read_text()):
            out=solve(c['invoices'],c['funds'])
            self.assertEqual([out['cleared'],out['net_funding']],c['expected'])
    def test_invalid(self):
        for t in [-1,0.1,2,3]:
            with self.assertRaises(ValueError): check([('a','b',2)],{'a':1,'b':0},[t])
    def test_oracle(self):
        r=Random(20261215)
        for _ in range(1000):
            names='ABCD'
            funds={k:r.randrange(4) for k in names}
            rows=[(*r.sample(names,2),r.randint(1,3)) for _ in range(r.randint(1,5))]
            best=(0,0)
            for x in product(*(range(m+1) for _,_,m in rows)):
                b={k:sum(t*((a==k)-(z==k)) for (a,z,m),t in zip(rows,x)) for k in names}
                if all(b[k]<=funds[k] for k in names):
                    best=max(best,(sum(x),-sum(max(0,v) for v in b.values())))
            out=solve(rows,funds)
            self.assertEqual((out['cleared'],-out['net_funding']),best)
if __name__=='__main__': unittest.main()
