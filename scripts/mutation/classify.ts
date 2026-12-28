/**
 * What the result of a check says about a mutation.
 *
 * Only BEHAVIORAL counts as detection: a test ran, and its expectation did not
 * hold. A nonzero exit code alone proves nothing. The mutant may not compile, a
 * tool may be missing, a port may be taken or the machine may be slow.
 */
export type Verdict =
  /** The check passed. */
  | 'PASSED'
  /** An assertion failed, or the code refused what the test says is valid. */
  | 'BEHAVIORAL'
  /** Solidity, circom or TypeScript syntax. The mutant never ran. */
  | 'COMPILATION'
  | 'TYPE_CHECK'
  /** Anything that is not evidence about the mutated rule. */
  | 'INFRASTRUCTURE';

export type Outcome =
  | Exclude<Verdict, 'PASSED'>
  | 'SURVIVED'
  /** Marked as equivalent with a reason, and no check noticed it. */
  | 'EQUIVALENT'
  /** Marked as equivalent, but a test does notice it. The mark is wrong. */
  | 'MISLABELLED';

export interface CheckResult {
  /** Null when the process was killed, for example by the time limit. */
  code: number | null;
  stdout: string;
  stderr: string;
}
export interface Finding {
  verdict: Verdict;
  /** The test that failed, or what went wrong. Lets a reader judge the relevance. */
  detail: string;
}
export interface TestFailure {
  test: string;
  type: string;
  didNotLoad: boolean;
  code: string;
  name: string;
  message: string;
}

const finding = (verdict: Verdict, detail = ''): Finding => ({
  verdict,
  detail: detail.replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim().slice(0, 160),
});
const killed = finding('INFRASTRUCTURE', 'stopped by the time limit or a signal');

/** Most useful evidence first: one real failure outweighs any noise around it. */
const RANK: readonly Verdict[] = ['BEHAVIORAL', 'COMPILATION', 'TYPE_CHECK', 'INFRASTRUCTURE', 'PASSED'];
export const strongest = (findings: readonly Finding[]): Finding =>
  RANK.map((verdict) => findings.find((f) => f.verdict === verdict)).find((f) => f !== undefined) ??
  finding('INFRASTRUCTURE', 'nothing was reported');

function classifyTestFailure(failure: TestFailure): Finding {
  const { test, type, didNotLoad, code, name, message } = failure;
  if (/Command failed: circom/.test(message)) return finding('COMPILATION', `circom: ${message}`);
  if (/SyntaxError|ERR_INVALID_TYPESCRIPT_SYNTAX/.test(`${name} ${message}`)) {
    return finding('COMPILATION', `${test}: ${message}`);
  }
  if (didNotLoad || type !== 'testCodeFailure') return finding('INFRASTRUCTURE', `${test}: ${type}, ${message}`);
  const refused =
    // A typed refusal by the shared code, or a circuit that is not satisfied.
    name === 'ZwaError' || /^(Error: )?Assert Failed/.test(message);
  if (code === 'ERR_ASSERTION' || refused) return finding('BEHAVIORAL', test);
  return finding('INFRASTRUCTURE', `${test}: crashed with ${name || 'an unknown error'}: ${message}`);
}

/** `node --test` with reporter.ts. */
export function classifyNodeTests({ code, stdout, stderr }: CheckResult): Finding {
  if (code === null) return killed;
  const failures = [...stdout.matchAll(/^ZWA-FAILURE (.+)$/gm)].map(
    ([, line]) => JSON.parse(line as string) as TestFailure,
  );
  if (failures.length > 0) return strongest(failures.map(classifyTestFailure));
  // Passing means that tests ran, not only that nothing was reported.
  if (code === 0 && /^ZWA-PASS$/m.test(stdout)) return finding('PASSED');
  return finding('INFRASTRUCTURE', `no test result: ${stderr}`);
}

interface ForgeSuite {
  test_results?: Record<string, { status: string; reason?: string | null }>;
}

/** `forge test --json`. */
export function classifyForge({ code, stdout, stderr }: CheckResult): Finding {
  if (code === null) return killed;
  if (/Compiler run failed/.test(stdout + stderr)) {
    return finding('COMPILATION', /^Error.*$/m.exec(stderr.replace(/^.*Compiler run failed.*$/m, ''))?.[0]);
  }
  let suites: Record<string, ForgeSuite>;
  try {
    suites = JSON.parse(stdout) as Record<string, ForgeSuite>;
  } catch {
    return finding('INFRASTRUCTURE', `no test result: ${stderr}`);
  }
  const results = Object.values(suites).flatMap((s) => Object.entries(s.test_results ?? {}));
  const failures = results.filter(([, { status }]) => status === 'Failure');
  if (failures.length > 0) {
    return strongest(
      failures.map(([test, { reason }]) =>
        // A failed setUp means no test ran. A cheatcode error is about the harness.
        test.startsWith('setUp') || /^vm\.|rejected too many inputs/.test(reason ?? '')
          ? finding('INFRASTRUCTURE', `${test}: ${reason ?? ''}`)
          : finding('BEHAVIORAL', test),
      ),
    );
  }
  if (code === 0 && results.length > 0) return finding('PASSED');
  return finding('INFRASTRUCTURE', `no test result: ${stderr}`);
}

/** A script whose own output says that it found the kind of problem it looks for. */
export const classifyScript =
  (found: RegExp, verdict: Verdict = 'BEHAVIORAL') =>
  ({ code, stdout, stderr }: CheckResult): Finding => {
    if (code === null) return killed;
    if (code === 0) return finding('PASSED');
    const line = found.exec(stdout + stderr)?.[0];
    return line === undefined ? finding('INFRASTRUCTURE', stderr || stdout) : finding(verdict, line);
  };

/** The outcome for one mutation, from every check that ran on it. */
export function outcomeOf(findings: readonly Finding[], equivalent: boolean): Outcome {
  const { verdict } = strongest(findings);
  if (verdict === 'BEHAVIORAL') return equivalent ? 'MISLABELLED' : 'BEHAVIORAL';
  if (verdict !== 'PASSED') return verdict;
  return equivalent ? 'EQUIVALENT' : 'SURVIVED';
}

/** Outcomes that leave nothing to do. */
export const isSettled = (outcome: Outcome): boolean =>
  outcome === 'BEHAVIORAL' || outcome === 'EQUIVALENT';
