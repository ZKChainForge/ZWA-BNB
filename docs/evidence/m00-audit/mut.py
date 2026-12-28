import subprocess,os,shutil,sys,time
from concurrent.futures import ThreadPoolExecutor
S=sys.argv[1]; C=S+'/clean'; env={**os.environ,'PATH':os.path.expanduser('~/.nvm/versions/node/v24.24.0/bin:')+os.environ['PATH']}
TS='node --test tests/*.test.ts'; SOL='forge test'; CIR='node --test tests/circuits/*.test.ts'; GEN='node scripts/generate-vectors.ts --check'; SEC='bash scripts/check-secrets.sh'; CAST='node scripts/verify-vectors-cast.ts'
o='shared/src/order.ts'; r='shared/src/credit/record.ts'; e='shared/src/credit/eligibility.ts'; so='shared/solidity/OrderV1.sol'; sr='shared/solidity/RepaymentRecordV1.sol'; ci='circuits/interface/order_public_inputs_v1.circom'; sch='shared/src/api/schemas.ts'
# (group, name, file, old, new, suite)
M=[
('R','order: swap recipient/refund words',o,"      recipient,\n      refundTo,\n      expiry,\n      nonce,\n      policyRoot,\n      policyVersion,\n    ],","      refundTo,\n      recipient,\n      expiry,\n      nonce,\n      policyRoot,\n      policyVersion,\n    ],",TS),
('R','order: expiry off by one',o,'nowSeconds > BigInt(order.expiry)','nowSeconds >= BigInt(order.expiry)',TS),
('R','order: integer range off by one','shared/src/encoding.ts','if (n > max)','if (n > max + 1n)',TS),
('R','order: allow nonce reuse',o,"if (existing !== commitment) fail('DuplicateNonce');",'',TS),
('R','order: skip chain check',o,"if (order.chainId !== domain.chainId) fail('WrongChain');",'',TS),
('R','create2: wrong prefix','shared/src/create2.ts','Uint8Array.of(0xff)','Uint8Array.of(0xfe)',TS),
('R','proof: swap limbs','shared/src/proof-inputs.ts','return { hi: n >> 128n, lo: n & UINT128_MAX }','return { lo: n >> 128n, hi: n & UINT128_MAX }',TS),
('R','credit oracle: strict threshold','tests/reference/credit-oracle.ts','>= 4n','> 4n',TS),
('R','credit oracle: minimum two loans','tests/reference/credit-oracle.ts','totalLoans < 3n','totalLoans < 2n',TS),
('R','credit: assume 6 decimals','shared/src/credit/policy.ts','10n ** BigInt(decimals)','10n ** 6n',TS),
('R','credit: skip source-head check',r,"if (context.sourceHistory.head !== head) fail('HistoryHeadMismatch');",'',TS),
('R','credit: accept any issuer',r,"if (!context.authorizedIssuers.includes(signer)) fail('UnauthorizedIssuer');",'',TS),
('R','waiver: skip authenticity',e,"if (request.authenticity !== 'VERIFIED') return deny('Unauthenticated');",'',TS),
('R','waiver: allow nonce replay',e,"if (request.isNonceUsed(r.nonce) !== false) return deny('NonceUsed');",'',TS),
('R','waiver: accept stale head',e,"if (r.sourceHistoryHead !== expected.sourceHistoryHead) return deny('StaleHistory');",'',TS),
('R','service: 1Click SUCCESS funds order','shared/src/order-state.ts',"    case 'SUCCESS':\n      return null;","      return null;\n    case 'SUCCESS':\n      return 'BNB_FUNDS_FINALIZED';",TS),
('R','fixture claims verified proof','service/src/fixture-data.ts',"proofSubmitted ? 'NOT_VERIFIED_FIXTURE'","proofSubmitted ? ('PRECHECK_PASSED' as never)",TS),
('R','sol: reorder struct fields',so,"    address recipient;\n    address refundTo; //","    address refundTo;\n    address recipient; //",SOL),
('R','sol: drop amount limit',so,'if (o.exactInput == 0 || o.exactInput > MAX_AMOUNT)','if (o.exactInput == 0)',SOL),
('R','sol: truncate a limb','shared/solidity/EligibilityInputsV1.sol','uint256(uint128(digest))','uint256(uint120(digest))',SOL),
('R','sol: change loan fee','shared/solidity/ProtocolFeesV1.sol','LOAN_FEE_BPS = 50','LOAN_FEE_BPS = 40',SOL),
('R','circuit: unconstrained limb',ci,'hiRange.in <== orderCommitmentHi;','hiRange.in <== 0;',CIR),
('R','circuit: swap public signals',ci,"    signal input orderCommitmentHi;\n    signal input orderCommitmentLo;","    signal input orderCommitmentLo;\n    signal input orderCommitmentHi;",CIR),
('R','vector digest altered','shared/vectors/order-v1.json','0xfa7b3df8','0xfa7b3df9',TS),
('R','private key committed','.env.example','ONE_CLICK_JWT=','ONE_CLICK_JWT=abc123\nPRIVATE_KEY=0x4c0883a6',SEC),
# ---- auditor's own additions
('A','sol: LATE accepted with dueAt=0',sr,'o.outcome == LATE && (o.dueAt == 0 || o.closedAt <= o.dueAt)','o.outcome == LATE && (o.closedAt <= o.dueAt)',SOL),
('A','ts: LATE accepted with dueAt=0',r,"outcome === OUTCOME.LATE && (dueAt === 0n || closedAt <= dueAt)","outcome === OUTCOME.LATE && (closedAt <= dueAt)",TS),
('A','waiver: drop offer-expiry check',e,"if (request.now > BigInt(terms.offerExpiry)) return deny('OfferExpired');",'',TS),
('A','waiver: result expiry off by one',e,'request.now > BigInt(r.expiry)','request.now >= BigInt(r.expiry)',TS),
('A','waiver: drop offerId check',e,"if (r.offerId !== terms.offerId) return deny('WrongOffer');",'',TS),
('A','waiver: drop loanTermsHash check',e,"if (r.loanTermsHash !== loanTermsHash(terms)) return deny('WrongLoanTerms');",'',TS),
('A','snapshot: finality off by one',r,'block > BigInt(snapshot.finalizedBlockNumber)','block >= BigInt(snapshot.finalizedBlockNumber)',TS),
('A','snapshot: drop record cap',r,"if (BigInt(input.records.length) > CREDIT_POLICY_V1.maxQualifyingLoans) fail('TooManyRecords');",'',TS),
('A','snapshot: drop source-count check',r,"if (context.sourceHistory.count !== BigInt(validated.length)) fail('IncompleteHistory');",'',TS),
('A','snapshot: drop per-record policy check',r,"if (record.policyVersion !== snapshot.policyVersion) fail('WrongPolicyVersion');",'',TS),
('A','schema: LIVE waiver without READY result',sch,"(v) => !v.waiverAvailable || (v.status === 'READY' && v.eligible === true)","() => true",TS),
('A','schema: fixture canFund may be true',sch,"  canFund: z.literal(false),\n  canExecute: z.literal(false),","  canFund: z.boolean(),\n  canExecute: z.literal(false),",TS),
('A','schema: fixture loans may carry unsigned calls',sch,"const noCalls = z.array(unsignedCallSchema).length(0);","const noCalls = z.array(unsignedCallSchema);",TS),
('A','schema: fixture may show refund tx',sch,"  refund: z.null(),\n  receipt: z.null(),","  refund: refundSchema.nullable(),\n  receipt: receiptSchema.nullable(),",TS),
('A','server: production guard removed','service/src/fixture-server.ts',"process.env['NODE_ENV'] === 'production'","false",TS),
('A','server: listens on all interfaces','service/src/fixture-server.ts',"const HOST = '127.0.0.1'","const HOST = '0.0.0.0'",TS),
('A','sol: drop refund sink check',so,'o.refundTo == address(0) || _isSink(o, o.refundTo)','o.refundTo == address(0)',SOL),
('A','sol: SELL fee compared with input leg',so,'o.direction == BUY ? o.exactInput : o.minOutput','o.exactInput',SOL),
('A','sol: policy root allows modulus',so,'o.policyRoot >= BN254_SCALAR_FIELD','o.policyRoot > BN254_SCALAR_FIELD',SOL),
('A','sol: record digest drops log index',sr,'                logIndex,\n                recordVersion,','                uint32(0),\n                recordVersion,',SOL),
('A','sol: result digest omits type hash','shared/solidity/CreditEligibilityV1.sol','abi.encode(RESULT_TYPEHASH, r)','abi.encode(r)',SOL),
('A','circuit: recipient range 161 bits',ci,'Num2Bits(160)','Num2Bits(161)',CIR),
('A','circuit: expiry range 63 bits',ci,'Num2Bits(64)','Num2Bits(63)',CIR),
('A','circuit: policy root nonzero check removed',ci,'policyRoot * policyRootInverse === 1;','',CIR),
('A','circuit: range by assert instead of constraint',ci,"    component loRange = Num2Bits(128);\n    loRange.in <== orderCommitmentLo;","    assert(orderCommitmentLo < 340282366920938463463374607431768211456);",CIR),
('A','secret: bare hex key in source','service/src/fixture-data.ts',"export const FIXTURE_TIME","export const signerKey = '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';\nexport const FIXTURE_TIME",SEC),
]
def one(a):
    i,(g,n,p,old,new,suite)=a; d=f'{S}/mut/{i}'
    shutil.rmtree(d,ignore_errors=True); subprocess.run(['cp','-Rc',C,d],check=True)
    f=f'{d}/{p}'; s=open(f).read(); c=s.count(old)
    if c!=1: shutil.rmtree(d); return g,n,f'SETUP ERROR ({c} matches)'
    if p: open(f,'w').write(s.replace(old,new))
    rc=subprocess.run(suite,shell=True,cwd=d,env=env,capture_output=True,text=True,timeout=100).returncode
    st='caught' if rc else 'SURVIVED relevant suite'
    if not rc:
        full=subprocess.run('npm test',shell=True,cwd=d,env=env,capture_output=True,text=True,timeout=200)
        st='SURVIVED full npm test' if full.returncode==0 else 'caught by npm test: '+','.join(l.split()[1] for l in full.stdout.splitlines() if l.startswith('FAIL'))
    shutil.rmtree(d); return g,n,st
t=time.time()
# unmodified control
ctl=f'{S}/mut/control'; shutil.rmtree(ctl,ignore_errors=True); subprocess.run(['cp','-Rc',C,ctl],check=True)
print('control npm test exit',subprocess.run('npm test',shell=True,cwd=ctl,env=env,capture_output=True).returncode); shutil.rmtree(ctl)
with ThreadPoolExecutor(5) as ex: res=list(ex.map(one,enumerate(M)))
for g,n,s in res: print(g,s.ljust(34),n)
for g in 'RA': x=[s for a,_,s in res if a==g]; print(g,len(x),'mutations;',sum(s.startswith('caught') for s in x),'caught;',sum(s.startswith('SURV') for s in x),'survived;',sum('SETUP' in s for s in x),'setup errors')
print(f'{time.time()-t:.0f}s')
