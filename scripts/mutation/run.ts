/**
 * Apply each mutation to a private copy of the repository and find out whether a
 * test notices. See classify.ts for what counts: only a failed expectation is a
 * detection. A mutant that does not compile, or a broken tool, is reported as such
 * and makes the run fail.
 *
 *   node scripts/mutation/run.ts [--group=R|A|N|G] [--match=text] [--jobs=n]
 *
 * Each worker owns one copy and uses about two processor cores. The default leaves
 * some free: an overloaded machine causes timeouts, and those are not results.
 * A worker restores its copy after every mutation. At the end the
 * copies must still equal the original. The tests that pin file hashes or mutation
 * targets are removed from the copies: they notice any edit at all, so they would
 * hide a missing test.
 *
 * It writes only to a new temporary directory, which it removes at the end.
 */
import { exec, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyForge,
  classifyNodeTests,
  classifyScript,
  isSettled,
  outcomeOf,
  strongest,
} from './classify.ts';
import type { CheckResult, Finding, Outcome } from './classify.ts';
import { MUTATIONS } from './mutations.ts';
import type { Mutation, Suite } from './mutations.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const jobs = Number(option('jobs') ?? Math.max(1, Math.floor(availableParallelism() / 2) - 1));
const selected = MUTATIONS.filter(
  (m) =>
    (option('group') === undefined || m.group === option('group')) &&
    m.name.includes(option('match') ?? ''),
);
if (selected.length === 0) throw new Error('no mutation matches');

interface Check {
  command: string;
  classify: (result: CheckResult) => Finding;
}
const nodeTests = (files: string): Check => ({
  command: `node --test --test-concurrency=2 --test-reporter=./scripts/mutation/reporter.ts ${files}`,
  classify: classifyNodeTests,
});
const forge = (filter = ''): Check => ({ command: `forge test --threads 2 --json ${filter}`, classify: classifyForge });

const SUITES: Record<Suite, Check> = {
  TS: nodeTests('"tests/*.test.ts"'),
  SOL: forge(),
  CIR: nodeTests('"tests/circuits/*.test.ts"'),
  SEC: { command: 'node scripts/check-secrets.ts', classify: classifyScript(/POSSIBLE SECRET.*/) },
};
/** Everything else in npm test, except formatting, which says nothing about behaviour. */
const OTHERS: Check[] = [
  { command: 'node scripts/generate-vectors.ts --check', classify: classifyScript(/STALE.*|ZwaError.*/) },
  { command: 'node scripts/verify-vectors-cast.ts', classify: classifyScript(/^FAIL .*/m) },
  { command: 'python3 -I scripts/verify-vectors-independent.py', classify: classifyScript(/MISMATCH.*|AssertionError.*/) },
  { command: 'npx --no-install tsc --noEmit -p tsconfig.json', classify: classifyScript(/error TS\d+.*/, 'TYPE_CHECK') },
];

/** The tests closest to a file. They run first, because one failed expectation settles it. */
const NEAREST: [RegExp, Check][] = [
  [/^shared\/src\/credit\/|credit-oracle/, nodeTests('tests/credit.test.ts')],
  [/^shared\/src\/(order|encoding)\.ts|order-v1\.json/, nodeTests('tests/order.test.ts')],
  [/^shared\/src\/(create2|proof-inputs)\.ts/, nodeTests('tests/create2.test.ts tests/proof-inputs.test.ts')],
  [/^shared\/src\/fees\.ts/, nodeTests('tests/fees.test.ts')],
  [/^shared\/src\/order-policy\.ts/, nodeTests('tests/order-policy.test.ts')],
  [/^shared\/src\/order-state\.ts/, nodeTests('tests/order-state.test.ts')],
  [/^shared\/src\/(root-registry|proof-submission)\.ts/, nodeTests('tests/proof-submission.test.ts')],
  [/^shared\/src\/(funding-request|authorization)\.ts/, nodeTests('tests/funding-authorization.test.ts')],
  [/^shared\/src\/(funding-gate|api\/live-order)\.ts/, nodeTests('tests/funding-gate.test.ts')],
  [/^shared\/src\/api\/schemas\.ts/, nodeTests('tests/api-contract.test.ts tests/fixture-api.test.ts')],
  [/^service\/src\/fixture-(api|data)\.ts/, nodeTests('tests/fixture-api.test.ts')],
  [/^service\/src\/fixture-server\.ts/, nodeTests('tests/fixture-server.test.ts')],
  [/^(service\/src\/(live-config|redact)|scripts\/check-)/, nodeTests('tests/guards.test.ts')],
  [/CreditVerifierCallV2/, forge('--match-contract CreditVerifierCall')],
  [/LoanV2|CreditSnapshotV2|CreditEligibilityV2/, forge('--match-contract CreditV2Conformance')],
  [/OrderV1|EligibilityInputsV1/, forge('--match-contract OrderV1Conformance')],
  [/OrderPolicyV1|ProtocolFeesV1|TestOrderFactory/, forge('--match-contract "TradingRules|RefundIndependence"')],
  [/TestRootRegistry/, forge('--match-contract TestRootRegistry')],
  [/TestCreditSources/, forge('--match-contract "TestBorrowerRegistry|TestLoanBook"')],
];

const work = mkdtempSync(join(tmpdir(), 'zwa-mutation-'));
const run = (command: string, cwd: string): Promise<CheckResult> =>
  new Promise((resolve) => {
    exec(command, { cwd, timeout: 300_000, maxBuffer: 1 << 28 }, (error, stdout, stderr) =>
      resolve({
        // A process stopped by a signal has no exit code of its own.
        code: error === null ? 0 : error.killed === true || error.signal != null ? null : (error.code ?? 1),
        stdout,
        stderr,
      }),
    );
  });
/** A failure of the machine may be passing, so it gets one more try. */
async function check({ command, classify }: Check, cwd: string): Promise<Finding> {
  const first = classify(await run(command, cwd));
  return first.verdict === 'INFRASTRUCTURE' ? classify(await run(command, cwd)) : first;
}

const template = join(work, 'template');
function copy(from: string, name: string): string {
  const to = join(work, name);
  // On macOS -c clones blocks, which makes a copy of node_modules almost free.
  if (process.platform === 'darwin') execFileSync('cp', ['-Rc', from, to]);
  else cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  return to;
}

interface Result {
  m: Mutation;
  outcome: Outcome;
  detail: string;
}

async function evaluate(m: Mutation, dir: string): Promise<Result> {
  const file = join(dir, m.file);
  const source = readFileSync(file, 'utf8');
  const matches = source.split(m.find).length - 1;
  if (matches !== 1) {
    return { m, outcome: 'INFRASTRUCTURE', detail: `the text to replace occurs ${matches} times` };
  }
  const findings: Finding[] = [];
  const detected = () => findings.some((f) => f.verdict === 'BEHAVIORAL');
  try {
    writeFileSync(file, source.replace(m.find, () => m.replace));
    const nearest = NEAREST.find(([pattern]) => pattern.test(m.file))?.[1];
    if ((m.suite === 'TS' || m.suite === 'SOL') && nearest !== undefined) {
      findings.push(await check(nearest, dir));
    }
    if (!detected()) findings.push(await check(SUITES[m.suite], dir));
    if (!detected()) {
      const rest = Object.entries(SUITES).flatMap(([name, suite]) => (name === m.suite ? [] : [suite]));
      for (const other of [...rest, ...OTHERS]) {
        findings.push(await check(other, dir));
        if (detected()) break;
      }
    }
    return { m, outcome: outcomeOf(findings, m.equivalent !== undefined), detail: strongest(findings).detail };
  } finally {
    writeFileSync(file, source);
    // Foundry replays saved counterexamples, which would help catch the next mutant.
    rmSync(join(dir, 'cache'), { recursive: true, force: true });
  }
}

try {
  copy(root.replace(/\/$/, ''), 'template');
  for (const pin of ['interface-groups', 'mutation-runner']) rmSync(join(template, `tests/${pin}.test.ts`));
  const control = await Promise.all([...Object.values(SUITES), ...OTHERS].map((c) => check(c, template)));
  for (const { verdict, detail } of control) {
    if (verdict !== 'PASSED') throw new Error(`the unmodified copy fails, so no result would mean anything: ${detail}`);
  }
  console.log(`control: the unmodified copy passes all ${control.length} checks`);

  const queue = selected.map((m, i) => [m, i] as const);
  const results: Result[] = [];
  const files = 'git ls-files -z --cached --others --exclude-standard | xargs -0 shasum 2>/dev/null; ls cache 2>/dev/null';
  const original = (await run(files, template)).stdout;
  const worker = async (_: unknown, id: number) => {
    const dir = copy(template, `worker-${id}`);
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      results[next[1]] = await evaluate(next[0], dir);
    }
    const now = (await run(files, dir)).stdout;
    if (now !== original) {
      const changed = now.split('\n').filter((line) => !original.includes(line));
      throw new Error(`worker ${id} was not restored: ${changed.join('; ') || 'a file is missing'}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, selected.length) }, worker));

  for (const { m, outcome, detail } of results) {
    console.log(`${m.group}  ${outcome.padEnd(14)} ${m.name}  [${m.equivalent ?? detail}]`);
  }
  const counts = (own: readonly Result[]) =>
    [...new Set(own.map((r) => r.outcome))].map((o) => `${o} ${own.filter((r) => r.outcome === o).length}`).join(', ');
  for (const group of new Set(selected.map((m) => m.group))) {
    const own = results.filter((r) => r.m.group === group);
    console.log(`group ${group}: ${own.length} mutations: ${counts(own)}`);
  }
  console.log(`total: ${results.length} of ${MUTATIONS.length} listed mutations: ${counts(results)}`);
  if (results.some((r) => !isSettled(r.outcome))) process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
