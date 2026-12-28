import json,struct
P=21888242871839275222246405745257275088548364400416034343698204186575808495617
b=open('order_public_inputs_v1_main.r1cs','rb').read(); assert b[:4]==b'r1cs'
ns=struct.unpack('<I',b[8:12])[0]; o=12; sec={}
for _ in range(ns):
    t,l=struct.unpack('<IQ',b[o:o+12]); sec[t]=(o+12,l); o+=12+l
o=sec[1][0]; fs=struct.unpack('<I',b[o:o+4])[0]; o+=4+fs
nW,nPubOut,nPubIn,nPrv=struct.unpack('<IIII',b[o:o+16]); nC=struct.unpack('<I',b[o+24:o+28])[0]
print(f'wires={nW} pubOut={nPubOut} pubIn={nPubIn} prvIn={nPrv} constraints={nC}')
o=sec[2][0]; cons=[]
def lc():
    global o
    n=struct.unpack('<I',b[o:o+4])[0]; o+=4; r=[]
    for _ in range(n): r.append((struct.unpack('<I',b[o:o+4])[0],int.from_bytes(b[o+4:o+4+fs],'little'))); o+=4+fs
    return r
for _ in range(nC): cons.append((lc(),lc(),lc()))
w=[int(x) for x in json.load(open('w.json'))]
ev=lambda l,w:sum(c*w[i] for i,c in l)%P
viol=lambda w:sum((ev(a,w)*ev(b_,w)-ev(c,w))%P!=0 for a,b_,c in cons)
print('honest witness violations:',viol(w))
names=['credentialRoot','policyRoot','hi','lo','recipient','orderExpiry']
for i,n in enumerate(names,1):
    used=sum(any(j==i for l in k for j,_ in l) for k in cons); x=w[:]; x[i]=(x[i]+1)%P
    # signals sharing a constraint with this one that are also public
    rel=[names[j-1] for k in cons if any(q==i for l in k for q,_ in l) for l in k for j,_ in l if 1<=j<=6 and j!=i]
    print(f'{n:16} in {used} constraint(s); +1 violates {viol(x)}; constrained together with other public signals: {rel or "none"}')
unused=[i for i in range(1,nW) if not any(j==i for k in cons for l in k for j,_ in l)]; print('wires in no constraint:',unused)
