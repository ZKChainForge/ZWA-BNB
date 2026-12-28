/**
 * Refuse secrets in tracked or about-to-be-tracked files. A coarse net, not a
 * substitute for a dedicated scanner before release. It never prints a value it
 * finds, because CI logs are often public.
 *
 * Usage: node scripts/check-secrets.ts [repository]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));

const FORBIDDEN_FILE =
  /(^|\/)(\.env(\..*)?|id_(rsa|ecdsa|ed25519)|[^/]+\.(pem|key|p12|pfx|zkey|ptau|wtns))$|(^|\/)keystores?\//;
const ALLOWED_FILE = new Set(['.env.example']);

const RULES: [string, RegExp][] = [
  ['private key block', /BEGIN [A-Z ]*PRIVATE KEY/g],
  [
    'named secret',
    /(?:PRIVATE_KEY|MNEMONIC|SEED_PHRASE|SECRET_KEY|API_KEY|API_TOKEN|ACCESS_TOKEN|PASSWORD|JWT)[A-Z_]*\s*[=:]\s*["'`]?([A-Za-z0-9][^\s"'`,;]*)/g,
  ],
  ['AWS key', /AKIA[0-9A-Z]{16}/g],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/g],
  ['model provider key', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['JSON web token', /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g],
  ['URL with credentials', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`$<{]+:[^\s/@"'`$<{]+@/g],
  ['extended private key', /\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{60,}/g],
  ['Zcash spending or viewing key', /\b(?:secret-extended-key-\w+1|zxviews1|uview1|uivk1)[0-9a-z]{20,}/g],
  ['mnemonic phrase', /["'`](?:[a-z]{3,8} ){11}(?:(?:[a-z]{3,8} ){3}){0,4}[a-z]{3,8}["'`]/g],
  // A raw private key is 32 bytes and carries no name.
  ['32-byte hex value', /(?<![0-9a-fA-F])(?:0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])/g],
];

/** Public constants that are 32 bytes long. Add one only with its source. */
const PUBLIC_WORDS = new Set([
  // secp256k1 group order, and half of it
  'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141',
  '7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0',
  // keccak256 of nothing, and of "abc"
  'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
  '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45',
  // SHA-256 of the M00 starter archive, docs/M00-IMPLEMENTATION-REPORT.md
  '3909d9abd51dd19db6adadf2dbdbdfe2416946dd0f29c530ccb9d4d42409ea36',
]);

/**
 * A 32-byte value in the shared vectors is public: vectors are regenerated or
 * pinned by hash on every test run. The two hash lists are compared with the
 * files they name.
 */
const HASH_LISTS = new Set(['shared/interface-groups.json', 'docs/evidence/m00-audit/SHA256SUMS']);
const VECTORS = /^shared\/vectors\/[a-z0-9-]+\.json$/;

/** Planted fakes and printed digests inside preserved audit evidence: exact file, rule and count. */
const EVIDENCE: Record<string, Record<string, number>> = {
  'docs/evidence/m00-audit/mut.py': { 'named secret': 1, '32-byte hex value': 1 },
  'docs/evidence/m00-audit/adv-output-at-baseline.txt': { '32-byte hex value': 1 },
  'docs/evidence/m00-audit/adv-solidity-output-at-baseline.txt': { '32-byte hex value': 1 },
};

const repeated = (hex: string) => /^(..)\1{31}$/.test(hex) || /^0+[0-9a-f]{1,4}$/i.test(hex);

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\0')
  .filter((path) => path !== '' && statSync(join(root, path), { throwIfNoEntry: false })?.isFile());

const vectorWords = new Set(
  files
    .filter((path) => VECTORS.test(path))
    .flatMap((path) => readFileSync(join(root, path), 'utf8').match(/[0-9a-f]{64}/g) ?? []),
);

const findings: string[] = [];
for (const path of files) {
  if (FORBIDDEN_FILE.test(path) && !ALLOWED_FILE.has(path)) findings.push(`${path}: forbidden file`);
  const bytes = readFileSync(join(root, path));
  if (bytes.includes(0)) continue; // binary
  const text = bytes.toString('utf8');
  for (const [rule, pattern] of RULES) {
    const hits = [...text.matchAll(pattern)].filter((match) => {
      if (rule !== '32-byte hex value') return true;
      const hex = (match[1] as string).toLowerCase();
      return (
        !PUBLIC_WORDS.has(hex) && !vectorWords.has(hex) && !repeated(hex) && !HASH_LISTS.has(path)
      );
    });
    if (hits.length === 0 || hits.length === EVIDENCE[path]?.[rule]) continue;
    for (const hit of hits) {
      const line = text.slice(0, hit.index).split('\n').length;
      findings.push(`${path}:${line}: ${rule} (${hit[0].length} characters, not shown)`);
    }
  }
}

for (const finding of findings) console.error(`POSSIBLE SECRET ${finding}`);
if (findings.length === 0) console.log(`secret scan: ${files.length} files, nothing found`);
else process.exitCode = 1;
