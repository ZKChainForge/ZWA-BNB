import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ZwaError } from '@zwa/shared';

/** Vectors are parsed loosely on purpose: tests treat them as external input. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadVectors(name: string): any {
  return JSON.parse(readFileSync(new URL(`../shared/vectors/${name}`, import.meta.url), 'utf8'));
}

export function rejectsWith(code: string, run: () => unknown): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ZwaError, `expected ZwaError ${code}, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}
