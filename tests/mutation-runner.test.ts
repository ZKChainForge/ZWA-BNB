/**
 * The mutation runner must not mistake a broken tool for a detected mutation. The
 * samples are real output of Node, forge and circom, shortened.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import {
  classifyForge,
  classifyNodeTests,
  classifyScript,
  isSettled,
  outcomeOf,
} from '../scripts/mutation/classify.ts';
import type { Outcome, Verdict } from '../scripts/mutation/classify.ts';
import { MUTATIONS } from '../scripts/mutation/mutations.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const result = (code: number | null, stdout = '', stderr = '') => ({ code, stdout, stderr });

// ------------------------------------------------------ node, really executed

const dir = mkdtempSync(join(tmpdir(), 'zwa-classify-'));
after(() => rmSync(dir, { recursive: true, force: true }));
/** Runs like the runner does: a relative path, and the fault may be in an imported module. */
function runNodeTest(source: string, module = ''): Verdict {
  writeFileSync(join(dir, 'module.ts'), `export const x = 1;\n${module}`);
  writeFileSync(join(dir, 'sample.test.ts'), `import assert from 'node:assert/strict'; import { before, test } from 'node:test';\n${source}`);
  // Without this, a nested run reports to its parent and prints nothing.
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  const run = spawnSync(
    process.execPath,
    ['--test', `--test-reporter=${ROOT}scripts/mutation/reporter.ts`, 'sample.test.ts'],
    { cwd: dir, encoding: 'utf8', env },
  );
  return classifyNodeTests({ code: run.status, stdout: run.stdout, stderr: run.stderr }).verdict;
}

for (const [name, verdict, source] of [
  ['passing test', 'PASSED', `test('a', () => {});`],
  ['failed assertion', 'BEHAVIORAL', `test('a', () => assert.equal(1, 2));`],
  ['missing rejection', 'BEHAVIORAL', `test('a', async () => { await assert.rejects(Promise.resolve()); });`],
  ['valid input refused by the code', 'BEHAVIORAL', `test('a', () => { throw Object.assign(new Error('x'), { name: 'ZwaError' }); });`],
  ['syntax error', 'COMPILATION', `const x = ;`],
  ['missing export', 'COMPILATION', `import { nothing } from 'node:fs'; test('a', () => nothing());`],
  ['circuit that does not compile', 'COMPILATION', `before(() => { throw new Error('Command failed: circom x'); }); test('a', () => {});`],
  ['crash while loading', 'INFRASTRUCTURE', `throw new Error('no fixture');`],
  ['crash inside a test', 'INFRASTRUCTURE', `test('a', () => { (undefined as never as { b: () => void }).b(); });`],
  ['missing tool', 'INFRASTRUCTURE', `import { execFileSync } from 'node:child_process'; test('a', () => { execFileSync('no-such-tool'); });`],
  ['port in use', 'INFRASTRUCTURE', `test('a', () => { throw Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }); });`],
  ['timeout', 'INFRASTRUCTURE', `test('a', { timeout: 20 }, () => new Promise((r) => setTimeout(r, 500)));`],
  ['failed assertion next to a crash', 'BEHAVIORAL', `test('a', () => { throw new Error('x'); }); test('b', () => assert.ok(false));`],
] as const) {
  test(`node: ${name} -> ${verdict}`, () => assert.equal(runNodeTest(source), verdict));
}

const IMPORTER = `import { x } from './module.ts'; test('a', () => assert.equal(x, 1));`;
for (const [name, verdict, module] of [
  ['intact', 'PASSED', ''],
  ['does not parse', 'COMPILATION', 'const y = ;'],
  ['crashes while loading', 'INFRASTRUCTURE', `throw new Error('disk');`],
] as const) {
  test(`node: imported module ${name} -> ${verdict}`, () => {
    assert.equal(runNodeTest(IMPORTER, module), verdict);
  });
}

// ---------------------------------------------------------------- recorded output

const forge = (...tests: [string, string, string | null][]) =>
  JSON.stringify({
    'x.t.sol:X': { test_results: Object.fromEntries(tests.map(([name, status, reason]) => [name, { status, reason }])) },
  });
const script = classifyScript(/STALE.*/);
for (const [name, verdict, actual] of [
  ['forge: all passed', 'PASSED', classifyForge(result(0, forge(['test_A()', 'Success', null])))],
  ['forge: missing revert', 'BEHAVIORAL', classifyForge(result(1, forge(['test_A()', 'Failure', 'next call did not revert as expected'])))],
  ['forge: compiler error', 'COMPILATION', classifyForge(result(1, '', "Error: Compiler run failed:\nError (2314): Expected ';' but got 'if'"))],
  ['forge: setUp failed', 'INFRASTRUCTURE', classifyForge(result(1, forge(['setUp()', 'Failure', 'EvmError: Revert'])))],
  ['forge: unreadable vector file', 'INFRASTRUCTURE', classifyForge(result(1, forge(['test_A()', 'Failure', 'vm.readFile: No such file'])))],
  ['forge: no test ran', 'INFRASTRUCTURE', classifyForge(result(0, '{}'))],
  ['forge: not installed', 'INFRASTRUCTURE', classifyForge(result(127, '', 'forge: command not found'))],
  ['forge: killed', 'INFRASTRUCTURE', classifyForge(result(null))],
  ['node: killed', 'INFRASTRUCTURE', classifyNodeTests(result(null))],
  ['node: no test ran', 'INFRASTRUCTURE', classifyNodeTests(result(0))],
  ['script: finding', 'BEHAVIORAL', script(result(1, '', 'STALE order-v1.json'))],
  ['script: crash', 'INFRASTRUCTURE', script(result(1, '', 'Error: ENOENT'))],
  ['script: killed', 'INFRASTRUCTURE', script(result(null, 'STALE'))],
  ['script: passed', 'PASSED', script(result(0))],
  ['tsc: type error', 'TYPE_CHECK', classifyScript(/error TS\d+.*/, 'TYPE_CHECK')(result(1, 'a.ts(1,1): error TS2322: x'))],
  ['tsc: not installed', 'INFRASTRUCTURE', classifyScript(/error TS\d+.*/, 'TYPE_CHECK')(result(1, '', 'npm error could not determine executable'))],
] as const) {
  test(`${name} -> ${verdict}`, () => assert.equal(actual.verdict, verdict, actual.detail));
}

test('only a behavioural failure or a justified equivalent settles a mutation', () => {
  const of = (equivalent: boolean, ...verdicts: Verdict[]) =>
    outcomeOf(verdicts.map((verdict) => ({ verdict, detail: '' })), equivalent);
  assert.equal(of(false, 'PASSED', 'INFRASTRUCTURE', 'TYPE_CHECK', 'BEHAVIORAL'), 'BEHAVIORAL');
  assert.equal(of(false, 'PASSED', 'TYPE_CHECK'), 'TYPE_CHECK');
  assert.equal(of(false, 'COMPILATION', 'TYPE_CHECK', 'INFRASTRUCTURE'), 'COMPILATION');
  assert.equal(of(false, 'PASSED', 'INFRASTRUCTURE'), 'INFRASTRUCTURE');
  assert.equal(of(false, 'PASSED', 'PASSED'), 'SURVIVED');
  assert.equal(of(true, 'PASSED', 'PASSED'), 'EQUIVALENT');
  assert.equal(of(true, 'PASSED', 'BEHAVIORAL'), 'MISLABELLED');
  assert.equal(of(true, 'INFRASTRUCTURE'), 'INFRASTRUCTURE');
  assert.equal(outcomeOf([], false), 'INFRASTRUCTURE');
  const settled: Outcome[] = ['BEHAVIORAL', 'EQUIVALENT'];
  for (const outcome of ['BEHAVIORAL', 'COMPILATION', 'TYPE_CHECK', 'INFRASTRUCTURE', 'SURVIVED', 'EQUIVALENT', 'MISLABELLED'] as const) {
    assert.equal(isSettled(outcome), settled.includes(outcome), outcome);
  }
});

test('every mutation has its own name and one place to change', () => {
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  for (const m of MUTATIONS) {
    const matches = readFileSync(join(ROOT, m.file), 'utf8').split(m.find).length - 1;
    assert.equal(matches, 1, m.name);
    assert.notEqual(m.find, m.replace, m.name);
  }
});
