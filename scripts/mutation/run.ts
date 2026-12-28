/**
 * Apply each mutation to a private copy of the repository and check that a test
 * fails. Each worker owns one copy and restores it after every mutation; at the
 * end the copies must still equal the original. A mutation that no test notices is reported as a survivor.
 *
 *   node scripts/mutation/run.ts [--group=R|A|N] [--match=text] [--jobs=8]
 *
 * The hash pins on shared files are switched off in every copy. They notice any
 * edit at all, so they would hide a missing test.
 *
 * It writes only to a new temporary directory, which it removes at the end.
 */
import { exec, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUTATIONS, SUITES } from './mutations.ts';
import type { Mutation } from './mutations.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const jobs = Number(option('jobs') ?? '8');
const selected = MUTATIONS.filter(
  (m) =>
    (option('group') === undefined || m.group === option('group')) &&
    m.name.includes(option('match') ?? ''),
);

const work = mkdtempSync(join(tmpdir(), 'zwa-mutation-'));
const run = (command: string, cwd: string): Promise<{ code: number; output: string }> =>
  new Promise((resolve) => {
    exec(command, { cwd, timeout: 300_000, maxBuffer: 1 << 26 }, (error, stdout, stderr) =>
      resolve({ code: error === null ? 0 : (error.code ?? 1), output: stdout + stderr }),
    );
  });

/**
 * The tests closest to a file. They run first because one failing test settles
 * the matter. If they pass, the whole suite decides, and then the whole of npm test.
 */
const NEAREST: [RegExp, string][] = [
  [/^shared\/src\/credit\/|credit-oracle/, 'node --test tests/credit.test.ts'],
  [/^shared\/src\/(order|encoding)\.ts|order-v1\.json/, 'node --test tests/order.test.ts'],
  [/^shared\/src\/(create2|proof-inputs)\.ts/, 'node --test tests/create2.test.ts tests/proof-inputs.test.ts'],
  [/^shared\/src\/fees\.ts/, 'node --test tests/fees.test.ts'],
  [/^shared\/src\/order-policy\.ts/, 'node --test tests/order-policy.test.ts'],
  [/^shared\/src\/order-state\.ts/, 'node --test tests/order-state.test.ts'],
  [/^shared\/src\/(root-registry|proof-submission)\.ts/, 'node --test tests/proof-submission.test.ts'],
  [/^shared\/src\/(funding-request|authorization)\.ts/, 'node --test tests/funding-authorization.test.ts'],
  [/^shared\/src\/api\//, 'node --test tests/api-contract.test.ts tests/fixture-api.test.ts'],
  [/^service\/src\/fixture-(api|data)\.ts/, 'node --test tests/fixture-api.test.ts'],
  [/^service\/src\/fixture-server\.ts/, 'node --test tests/fixture-server.test.ts'],
  [/^(service\/src\/(live-config|redact)|scripts\/check-secrets)\.ts/, 'node --test tests/guards.test.ts'],
  [/CreditVerifierCallV2/, 'forge test --match-contract CreditVerifierCall'],
  [/LoanV2|CreditSnapshotV2|CreditEligibilityV2/, 'forge test --match-contract CreditV2Conformance'],
  [/OrderV1|EligibilityInputsV1/, 'forge test --match-contract OrderV1Conformance'],
  [/OrderPolicyV1|ProtocolFeesV1|TestOrderFactory/, 'forge test --match-contract "TradingRules|RefundIndependence"'],
  [/TestRootRegistry/, 'forge test --match-contract TestRootRegistry'],
  [/TestCreditSources/, 'forge test --match-contract "TestBorrowerRegistry|TestLoanBook"'],
];

const template = join(work, 'template');
function copy(from: string, name: string): string {
  const to = join(work, name);
  // On macOS -c clones blocks, which makes a copy of node_modules almost free.
  if (process.platform === 'darwin') execFileSync('cp', ['-Rc', from, to]);
  else cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  return to;
}

const MANIFEST = 'shared/interface-groups.json';

async function evaluate(m: Mutation, dir: string): Promise<{ m: Mutation; result: string }> {
  const file = join(dir, m.file);
  const source = readFileSync(file, 'utf8');
  const manifest = readFileSync(join(dir, MANIFEST), 'utf8');
  const matches = source.split(m.find).length - 1;
  if (matches !== 1) return { m, result: `SETUP ERROR: ${matches} matches` };
  try {
    writeFileSync(file, source.replace(m.find, () => m.replace));
    await run('node scripts/interface-groups.ts', dir);
    const nearest = NEAREST.find(([pattern]) => pattern.test(m.file))?.[1];
    const isTests = m.suite === 'TS' || m.suite === 'SOL';
    let relevant = await run((isTests ? nearest : undefined) ?? SUITES[m.suite], dir);
    if (relevant.code === 0) relevant = await run(SUITES[m.suite], dir);
    if (relevant.code !== 0) {
      // A mutant that does not compile was never tested.
      if (m.suite === 'SOL' && /Compiler run failed/.test(relevant.output)) {
        return { m, result: 'SETUP ERROR: does not compile' };
      }
      return { m, result: 'caught' };
    }
    const full = await run('npm test', dir);
    const failed = [...full.output.matchAll(/^FAIL\s+(\S+)/gm)].map((match) => match[1]);
    if (full.code !== 0) return { m, result: `caught by npm test: ${failed.join(', ')}` };
    return { m, result: 'SURVIVED' };
  } finally {
    writeFileSync(join(dir, MANIFEST), manifest);
    writeFileSync(file, source);
    // Foundry replays saved counterexamples, which would help catch the next mutant.
    rmSync(join(dir, 'cache'), { recursive: true, force: true });
  }
}

try {
  copy(root.replace(/\/$/, ''), 'template');
  rmSync(join(template, 'tests/interface-groups.test.ts'));
  const control = await run('npm test', template);
  if (control.code !== 0) {
    console.error(control.output);
    throw new Error('the unmodified copy fails, so no result would mean anything');
  }
  console.log('control: the unmodified copy passes npm test');

  const queue = selected.map((m, i) => [m, i] as const);
  const results: { m: Mutation; result: string }[] = [];
  const files = 'git ls-files -z --cached --others --exclude-standard | xargs -0 shasum 2>/dev/null; ls cache 2>/dev/null';
  const original = (await run(files, template)).output;
  const worker = async (_: unknown, id: number) => {
    const dir = copy(template, `worker-${id}`);
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      results[next[1]] = await evaluate(next[0], dir);
    }
    const now = (await run(files, dir)).output.split('\n');
    const changed = now.filter((line) => !original.includes(line));
    if (now.join('\n') !== original) {
      throw new Error(`worker ${id} was not restored: ${changed.join('; ') || 'a file is missing'}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, selected.length) }, worker));

  for (const { m, result } of results) console.log(`${m.group}  ${result.padEnd(9)} ${m.name}`);
  for (const group of new Set(selected.map((m) => m.group))) {
    const own = results.filter((r) => r.m.group === group);
    const caught = own.filter((r) => r.result.startsWith('caught')).length;
    console.log(`group ${group}: ${caught}/${own.length} caught`);
  }
  if (results.some((r) => !r.result.startsWith('caught'))) process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
