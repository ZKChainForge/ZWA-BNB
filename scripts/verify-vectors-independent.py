"""Independent re-derivation of every shared vector. Pure Python, own Keccak.

Written by the M00 auditor and extended in M00-R1 with the version 2 credit
structs, fees and order rules. The original is preserved, unchanged, in
docs/evidence/m00-audit/indep.py. It imports nothing from this repository and
reads only the JSON vectors. Every type string is typed here by hand.

Usage: python3 -I scripts/verify-vectors-independent.py [vectors directory]
"""
import json, sys, os

V = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shared', 'vectors')
load = lambda n: json.load(open(os.path.join(V, n)))

# ---- Keccak-256 from the Keccak reference (rate 1088, pad 0x01)
RC, ROT = [], {}
def _lfsr():
    r = 1
    while True:
        yield r & 1
        r = ((r << 1) ^ (0x171 if r & 0x80 else 0)) & 0xFF if r & 0x80 else (r << 1)
_g = _lfsr()
for _ in range(24):
    c = 0
    for j in range(7):
        if next(_g): c |= 1 << ((1 << j) - 1)
    RC.append(c)
x, y = 1, 0
ROT[(0, 0)] = 0
for t in range(24):
    ROT[(x, y)] = ((t + 1) * (t + 2) // 2) % 64
    x, y = y, (2 * x + 3 * y) % 5
M = (1 << 64) - 1
rol = lambda v, n: ((v << n) | (v >> (64 - n))) & M if n else v
def f(A):
    for rc in RC:
        C = [A[x][0] ^ A[x][1] ^ A[x][2] ^ A[x][3] ^ A[x][4] for x in range(5)]
        D = [C[(x - 1) % 5] ^ rol(C[(x + 1) % 5], 1) for x in range(5)]
        A = [[A[x][y] ^ D[x] for y in range(5)] for x in range(5)]
        B = [[0] * 5 for _ in range(5)]
        for x in range(5):
            for y in range(5):
                B[y][(2 * x + 3 * y) % 5] = rol(A[x][y], ROT[(x, y)])
        A = [[B[x][y] ^ (~B[(x + 1) % 5][y] & M & B[(x + 2) % 5][y]) for y in range(5)] for x in range(5)]
        A[0][0] ^= rc
    return A
def keccak(m: bytes) -> bytes:
    p = bytearray(m); p.append(1)
    while len(p) % 136: p.append(0)
    p[-1] |= 0x80
    A = [[0] * 5 for _ in range(5)]
    for o in range(0, len(p), 136):
        for i in range(17):
            A[i % 5][i // 5] ^= int.from_bytes(p[o + 8 * i:o + 8 * i + 8], 'little')
        A = f(A)
    return b''.join(A[i % 5][i // 5].to_bytes(8, 'little') for i in range(4))
assert keccak(b'').hex() == 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'
assert keccak(b'abc').hex() == '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45'
assert keccak(b'a' * 200) != keccak(b'a' * 201)

ok = bad = 0
def eq(label, a, b):
    global ok, bad
    if a == b: ok += 1
    else: bad += 1; print('MISMATCH', label, a, b)

R = 21888242871839275222246405745257275088548364400416034343698204186575808495617
W = {'uint8': 8, 'uint16': 16, 'uint32': 32, 'uint64': 64, 'uint256': 256}
def word(ty, v):
    if ty == 'bool': return int(bool(v)).to_bytes(32, 'big')
    if ty == 'address': n = int(v, 16); assert n < 1 << 160 and len(v) == 42
    elif ty == 'bytes32': n = int(v, 16); assert len(v) == 66
    else: n = int(v); assert 0 <= n < 1 << W[ty], (ty, v)
    return n.to_bytes(32, 'big')
class T:
    def __init__(s, name, fields):
        s.f = [tuple(a.split()) for a in fields.split(',')]
        s.str = f"{name}({fields})"; s.th = keccak(s.str.encode())
    def enc(s, d):
        assert list(d) == [n for _, n in s.f], (list(d), s.f)
        return s.th + b''.join(word(t, d[n]) for t, n in s.f)
    def h(s, d): return keccak(s.enc(d))
hx = lambda b: '0x' + b.hex()

ORDER = T('ZWAOrderV1', 'uint256 chainId,address factory,uint8 direction,address tokenIn,address tokenOut,uint256 exactInput,uint256 minOutput,uint256 maxFee,address recipient,address refundTo,uint64 expiry,bytes32 nonce,uint256 policyRoot,uint64 policyVersion')
OUT = T('ZWALoanOutcomeV1', 'uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,address principalToken,uint256 principal,uint8 outcome,uint64 dueAt,uint64 closedAt,uint64 sequence')
HEAD = T('ZWAHistoryHeadV1', 'bytes32 previousHead,bytes32 outcomeDigest')
REC = T('ZWARepaymentRecordV1', 'bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 recordVersion,uint64 policyVersion')
SNAP = T('ZWARepaymentSnapshotV1', 'uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,uint64 issuedAt')
TERMS = T('ZWALoanTermsV1', 'uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,address collateralToken,uint256 collateralAmount,address loanToken,uint256 principal,uint16 protocolFeeBps,uint64 dueAt,uint64 offerExpiry')
RES = T('ZWAEligibilityResultV1', 'bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 sourceRecordVersion,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible')

o = load('order-v1.json')
eq('typeString', ORDER.str, o['typeString']); eq('typeHash', hx(ORDER.th), o['typeHash'])
base = o['valid'][0]['order']
for v in o['valid']:
    e = ORDER.enc(v['order']); eq(v['name'] + ' len', len(e), 480)
    eq(v['name'] + ' enc', hx(e), v['encoded']); eq(v['name'] + ' hash', hx(keccak(e)), v['commitment'])
for m in o['mutations']:
    diff = [k for k in base if base[k] != m['order'][k]]
    eq('mutation isolates ' + m['field'], diff, [m['field']])
    eq('mutation ' + m['field'], hx(ORDER.h(m['order'])), m['commitment'])
eq('14 fields mutated', [m['field'] for m in o['mutations']], [n for _, n in ORDER.f])

# own mutations: +1 / bit flip on each field, plus every pairwise swap of same-width words
seen = {ORDER.h(base)}
for t, n in ORDER.f:
    d = dict(base); d[n] = '0x%0*x' % (len(d[n]) - 2, int(d[n], 16) ^ 1) if d[n].startswith('0x') else str(int(d[n]) + 1)
    seen.add(ORDER.h(d))
eq('own single-field mutations distinct', len(seen), 15)
for a, b in [('recipient', 'refundTo'), ('tokenIn', 'tokenOut'), ('exactInput', 'minOutput'), ('minOutput', 'maxFee'), ('factory', 'recipient')]:
    d = dict(base); d[a], d[b] = d[b], d[a]
    eq(f'swap {a}/{b} changes hash', ORDER.h(d) != ORDER.h(base), True)

c = load('create2-v1.json')
create2 = lambda dep, salt, h: hx(keccak(b'\xff' + bytes.fromhex(dep[2:]) + bytes.fromhex(salt[2:]) + h)[12:])
for i, v in enumerate(c['eip1014']):
    h = keccak(bytes.fromhex(v['initCode'][2:])); eq(f'eip1014 {i} hash', hx(h), v['initCodeHash'])
    eq(f'eip1014 {i}', create2(v['deployer'], v['salt'], h), v['expected'])
ich = keccak(bytes.fromhex(c['probeInitCode'][2:])); eq('probe hash', hx(ich), c['probeInitCodeHash'])
eq('probe init code length', len(c['probeInitCode'][2:]) // 2, 22)
for v, w in zip(c['orders'], o['valid']):
    eq('addr ' + v['name'], create2(w['order']['factory'], hx(ORDER.h(w['order'])), ich), v['predicted'])

p = load('proof-inputs-v1.json')
for v, w in zip(p['orders'], o['valid']):
    n = int.from_bytes(ORDER.h(w['order']), 'big')
    exp = [p['credentialRoot'], w['order']['policyRoot'], str(n >> 128), str(n % 2**128), str(int(w['order']['recipient'], 16)), w['order']['expiry']]
    eq('signals ' + v['name'], v['inputs'], exp)
    eq('lossless ' + v['name'], (int(v['inputs'][2]) << 128) + int(v['inputs'][3]), n)
    eq('in field ' + v['name'], all(0 <= int(s) < R for s in v['inputs']), True)

k = load('credit-v1.json')
for t, key in [(OUT, 'loanOutcome'), (HEAD, 'historyHead'), (REC, 'repaymentRecord'), (SNAP, 'repaymentSnapshot'), (TERMS, 'loanTerms'), (RES, 'eligibilityResult')]:
    eq('type hash ' + key, hx(t.th), k['typeHashes'][key])
head, blob = '0x' + '00' * 32, b''
for i, v in enumerate(k['records']):
    od = hx(OUT.h(v['record']['outcome'])); eq(f'outcome {i}', od, v['outcomeDigest'])
    r = {'outcomeDigest': od, **{a: b for a, b in v['record'].items() if a != 'outcome'}}
    rd = REC.h(r); eq(f'record {i}', hx(rd), v['recordDigest']); blob += rd
    head = hx(HEAD.h({'previousHead': head, 'outcomeDigest': od})); eq(f'head {i}', head, v['headAfter'])
eq('snapshot head', head, k['snapshot']['historyHead']); eq('recordsDigest', hx(keccak(blob)), k['snapshot']['recordsDigest'])
eq('snapshot digest', hx(SNAP.h(k['snapshot'])), k['snapshotDigest'])
eq('terms', hx(TERMS.h(k['terms'])), k['termsHash']); eq('result.termsHash', k['result']['loanTermsHash'], k['termsHash'])
eq('result', hx(RES.h(k['result'])), k['resultDigest'])

# credit policy from the handbook text, exact rationals
from fractions import Fraction
def verdict(g, t): return 'INSUFFICIENT_HISTORY' if t < 3 else ('ELIGIBLE' if Fraction(g, t) >= Fraction(4, 5) else 'INELIGIBLE')
mand = [(2, 2, 'INSUFFICIENT_HISTORY'), (3, 3, 'ELIGIBLE'), (3, 4, 'INELIGIBLE'), (4, 5, 'ELIGIBLE'), (79, 100, 'INELIGIBLE'), (80, 100, 'ELIGIBLE')]
for g, t, e in mand:
    eq(f'mandatory {g}/{t}', verdict(g, t), e)
    if (g, t) != (0, 0): eq(f'vector has {g}/{t}', [x['expected'] for x in k['thresholds'] if (x['onTime'], x['total']) == (g, t)], [e])
for x in k['thresholds']: eq('threshold', verdict(x['onTime'], x['total']), x['expected'])
for x in k['principalThresholds']: eq('principal', int(x['principal']) >= 100 * 10**x['decimals'], x['qualifying'])
for x in load('fees-v1.json')['cases']: eq('fee ' + x['name'], int(x['amount']) * x['bps'] // 10000, int(x['fee']))

# ------------------------------------------------------------- M00-R1 additions

TERMS2 = T('ZWALoanTermsV2', 'uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,bytes32 borrowerCommitment,address collateralToken,uint256 collateralAmount,address loanToken,uint8 loanTokenDecimals,uint256 principal,uint16 protocolFeeBps,uint8 deadlineKind,uint64 dueAt,uint64 offerExpiry')
OUT2 = T('ZWALoanOutcomeV2', 'uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,bytes32 loanTermsHash,address principalToken,uint8 principalDecimals,uint256 principal,uint8 outcome,uint8 deadlineKind,uint64 openedAt,uint64 dueAt,uint64 closedAt,bytes32 evidenceHash,uint64 sequence,uint64 recordVersion,bytes32 supersedes')
HEAD2 = T('ZWAHistoryHeadV2', 'bytes32 previousHead,bytes32 outcomeDigest')
REC2 = T('ZWARepaymentRecordV2', 'bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 policyVersion')
DOM2 = T('ZWAEncryptionDomainV2Provisional', 'bytes32 scheme,uint256 hostChainId,address consumerContract,address inputSubmitter,bytes32 networkContext,bytes32 inputLayout')
SNAP2 = T('ZWARepaymentSnapshotV2', 'uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,address issuer,bytes32 encryptionDomain,uint64 encryptedInputCount,bytes32 encryptedInputsDigest,uint64 issuedAt,uint64 expiresAt')
RES2 = T('ZWAEligibilityResultV2', 'bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 snapshotVersion,bytes32 attestationDigest,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible')

k = load('credit-v2.json')
for t, key in [(TERMS2, 'loanTerms'), (OUT2, 'loanOutcome'), (HEAD2, 'historyHead'), (REC2, 'repaymentRecord'), (DOM2, 'encryptionDomain'), (SNAP2, 'repaymentSnapshot'), (RES2, 'eligibilityResult')]:
    eq('v2 type hash ' + key, hx(t.th), k['typeHashes'][key])
eq('v2 terms', hx(TERMS2.h(k['terms'])), k['termsHash'])
eq('v2 flexible terms', hx(TERMS2.h(k['flexibleTerms'])), k['flexibleTermsHash'])
eq('v2 domain', hx(DOM2.h(k['encryptionDomain'])), k['encryptionDomainDigest'])
eq('v2 snapshot names the domain', k['snapshot']['encryptionDomain'], k['encryptionDomainDigest'])
join = lambda words: b''.join(bytes.fromhex(w[2:]) for w in words)
eq('v2 encrypted inputs', hx(keccak(join(k['encryptedInputs']))), k['snapshot']['encryptedInputsDigest'])
eq('v2 one input per record', len(k['encryptedInputs']), len(k['records']))
eq('v2 snapshot', hx(SNAP2.h(k['snapshot'])), k['snapshotDigest'])
eq('v2 result', hx(RES2.h(k['result'])), k['resultDigest'])
eq('v2 result names the attestation', k['result']['attestationDigest'], k['snapshotDigest'])
eq('v2 result names the terms', k['result']['loanTermsHash'], k['termsHash'])

USDT, ZERO = k['terms']['loanToken'], '0x' + '00' * 32
latest = {v['record']['outcome']['loanId']: i for i, v in enumerate(k['records'])}
def score(i, x):
    """The policy text of docs/M00-GROUP-B-CREDIT.md, restated."""
    if latest[x['loanId']] != i: return ('0', 'SUPERSEDED')
    if x['principalToken'] != USDT: return ('0', 'UNSUPPORTED_ASSET')
    if int(x['principal']) < 100 * 10 ** 18: return ('0', 'BELOW_MINIMUM')
    if x['outcome'] == '5': return ('0', 'NO_DEADLINE')
    return ('1' if x['outcome'] == '1' else '2', 'COUNTED')
head, digests = ZERO, []
for i, v in enumerate(k['records']):
    x = v['record']['outcome']
    od = hx(OUT2.h(x)); eq(f'v2 outcome {i}', od, v['outcomeDigest'])
    rd = hx(REC2.h({'outcomeDigest': od, **{a: b for a, b in v['record'].items() if a != 'outcome'}}))
    eq(f'v2 record {i}', rd, v['recordDigest']); digests.append(rd)
    head = hx(HEAD2.h({'previousHead': head, 'outcomeDigest': od})); eq(f'v2 head {i}', head, v['headAfter'])
    eq(f'v2 score {i}', (v['scoreClass'], v['reason']), score(i, x))
eq('v2 history head', head, k['snapshot']['historyHead'])
eq('v2 records digest', hx(keccak(join(digests))), k['snapshot']['recordsDigest'])

def outcome_ok(kind, dk, opened, due, closed, evidence, superseding):
    """Accept or reject, restated from the outcome rules and not from any code."""
    if opened == 0 or (dk == 0) != (due == 0): return False
    if due and due <= opened: return False
    if closed < opened: return False
    if kind in (3, 4): facts = bool(evidence)
    else: facts = not evidence and kind == (5 if due == 0 else 1 if closed <= due else 2)
    return facts and not superseding  # the matrix holds first versions only
m = k['outcomeMatrix']
columns = [m[c] for c in ('outcome', 'deadlineKind', 'openedAt', 'dueAt', 'closedAt', 'evidence', 'superseding')]
eq('v2 matrix size', {len(c) for c in columns + [m['verdict']]}, {900})
eq('v2 matrix verdicts', [outcome_ok(*row) for row in zip(*columns)], [w == 0 for w in m['verdict']])
for x in k['thresholds']: eq('v2 threshold', verdict(x['onTime'], x['total']), x['expected'])
for x in k['principalThresholds']: eq('v2 principal', int(x['principal']) >= 100 * 10**x['decimals'], x['qualifying'])

a = load('fee-application-v1.json')
for x in a['sell']:
    g, cap, least = int(x['gross']), int(a['sellOrder']['maxFee']), int(a['sellOrder']['minOutput'])
    fee = min(g * 20 // 10000, cap)
    want = (str(fee), str(g - fee), '') if g - fee >= least else ('0', '0', 'InsufficientOutput')
    eq('sell ' + x['name'], (x['fee'], x['net'], x['error']), want)
for x in a['loan']:
    fee = 0 if x['waived'] else int(x['principal']) * 50 // 10000
    eq('loan ' + x['name'], (int(x['fee']), int(x['net'])), (fee, int(x['principal']) - fee))

q = load('order-policy-v1.json')
def issue(x):
    left = int(x['expiry']) - q['now']
    if left > 86400: return 'ExpiryTooFar'
    if left < 1800: return 'ExpiryTooSoon'
    if x['direction'] == '0': return 'FeeExceedsMax' if int(x['exactInput']) * 20 // 10000 > int(x['maxFee']) else ''
    if int(x['maxFee']) < int(x['minOutput']) * 20 // 10000: return 'MaxFeeTooLow'
    return '' if x['refundTo'] == x['recipient'] else 'SellRefundNotRecipient'
for x in q['issue']: eq('issue ' + x['name'], issue(x['order']), x['error'])
for x in q['clock']:
    y = q['clockOrder']
    domain = 'WrongChain' if x['chainId'] != y['chainId'] else 'WrongFactory' if x['factory'] != y['factory'] else ''
    over = x['now'] > int(y['expiry'])
    eq('execute ' + x['name'], x['execute'], domain or ('AlreadyExecuted' if x['executed'] else 'OrderExpired' if over else ''))
    eq('refund ' + x['name'], x['refund'], domain or ('' if x['executed'] or over else 'RefundNotOpen'))

# The verifier takes the whole order, then the credential root, then the proof.
g = load('funding-gate-v1.json')
SIG = 'verifyEligibility((uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64),uint256,bytes)'
eq('verifier signature', g['verifyEligibilitySignature'], SIG)
eq('verifier selector', g['verifyEligibilitySelector'], '0x' + keccak(SIG.encode())[:4].hex())
eq('gate time split', g['minQuoteRemainingSeconds'] + g['minSettlementSeconds'], q['minLifetimeSeconds'])

print(f'independent python: {ok} matched, {bad} mismatched')
sys.exit(bool(bad) or ok < 260)  # fewer matches means a check was lost
