"""Finds prime-order curves y^2 = x^3 + 7 over small primes (secp256k1's equation, tiny field).
Orders come from the CM formula and are then checked by point multiplication."""
import json, random
from math import isqrt
from sympy import isprime, nextprime
random.seed(20261230)
B=7
def add(P,Q,p):
    if P is None: return Q
    if Q is None: return P
    if P[0]==Q[0]:
        if (P[1]+Q[1])%p==0: return None
        l=3*P[0]*P[0]*pow(2*P[1],-1,p)%p
    else: l=(Q[1]-P[1])*pow(Q[0]-P[0],-1,p)%p
    x=(l*l-P[0]-Q[0])%p
    return x,(l*(P[0]-x)-P[1])%p
def mul(k,P,p):
    R=None
    while k:
        if k&1:R=add(R,P,p)
        P=add(P,P,p);k>>=1
    return R
def cornacchia3(p):  # p = a^2 + 3 b^2
    while True:
        r=pow(random.randrange(2,p),(p-1)//3,p)
        if r!=1: break
    t=(2*r+1)%p            # sqrt(-3)
    if t*2<p:t=p-t
    a,b=p,t
    while b*b>=p:a,b=b,a%b
    c=(p-b*b)
    assert c%3==0
    s=isqrt(c//3); assert s*s*3==c
    return b,s
def points(p,k):
    out=[];x=1
    while len(out)<k:
        r=(x**3+B)%p; y=pow(r,(p+1)//4,p)
        if y*y%p==r and y: out.append((x,min(y,p-y)))
        x+=1
    return out
res=[]
for bits in range(40,63,2):
    p=int(random.randrange(2**(bits-1)+2**(bits-2),2**bits))
    while True:
        p=int(nextprime(p))
        if p%12!=7: continue
        a,b=cornacchia3(p)
        tr={s*t for s in(1,-1) for t in(2*a,a+3*b,a-3*b)}
        pts=points(p,3)
        c=[p+1-t for t in tr if all(mul(p+1-t,P,p) is None for P in pts)]
        if len(c)==1 and isprime(c[0]) and c[0]!=p: break
    res.append(dict(bits=bits,p=str(p),n=str(c[0]),gx=str(pts[0][0]),gy=str(pts[0][1])))
json.dump(res,open('tools/curves.json','w'),indent=1)
for r in res: print(r)
