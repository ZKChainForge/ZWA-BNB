/**
 * A Node test reporter for the mutation runner. It prints one JSON line for each
 * failed test, with the cause, so that a failed assertion can be told apart from a
 * file that did not load, a missing tool or a timeout.
 */
import { resolve } from 'node:path';
import type { TestFailure } from './classify.ts';

interface Event {
  type: string;
  data: {
    name: string;
    file?: string;
    message?: string;
    details?: {
      error?: { failureType?: string; exitCode?: number; cause?: unknown };
    };
  };
}

export const FAILURE_PREFIX = 'ZWA-FAILURE ';

export default async function* reporter(source: AsyncIterable<Event>): AsyncGenerator<string> {
  const stderr = new Map<string, string>();
  for await (const { type, data } of source) {
    // Node reports a relative path with the output and an absolute one with the result.
    const file = resolve(data.file ?? '');
    if (type === 'test:stderr') stderr.set(file, (stderr.get(file) ?? '') + (data.message ?? ''));
    if (type === 'test:pass') yield 'ZWA-PASS\n';
    if (type !== 'test:fail') continue;
    const error = data.details?.error;
    const cause = error?.cause as { code?: unknown; name?: unknown; message?: unknown } | string | undefined;
    const isObject = typeof cause === 'object' && cause !== null;
    const failure: TestFailure = {
      test: data.name,
      type: error?.failureType ?? 'unknown',
      // Set only when a whole file ended without reporting its tests.
      didNotLoad: error?.exitCode !== undefined,
      code: isObject ? String(cause.code ?? '') : '',
      name: isObject ? String(cause.name ?? '') : '',
      // The line that names the error comes first, before the stack around it.
      message: [
        isObject ? String(cause.message) : String(cause),
        /^\w*Error\b.*$/m.exec(stderr.get(file) ?? '')?.[0] ?? '',
        stderr.get(file) ?? '',
      ]
        .join('\n')
        .slice(0, 4_000),
    };
    yield `${FAILURE_PREFIX}${JSON.stringify(failure)}\n`;
  }
}
