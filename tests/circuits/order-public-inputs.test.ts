/**
 * Compile the public-input layout with circom and compute real witnesses, so
 * the circuit-facing order and ranges are checked against the shared encoder.
 * No proof is generated and no key exists.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { PROOF_INPUT_NAMES, toCircuitInput } from '@zwa/shared';
import type { ProofInputsV1 } from '@zwa/shared';
import { loadVectors } from '../helpers.ts';
import { parseR1cs, provesNonzero, satisfies } from './r1cs.ts';
import type { R1cs } from './r1cs.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const NAME = 'order_public_inputs_v1_main';
const vectors = loadVectors('proof-inputs-v1.json');

interface WitnessCalculator {
  calculateWitness(input: Record<string, string>, sanityCheck: boolean): Promise<bigint[]>;
}
let out: string;
let calculator: WitnessCalculator;
let r1cs: R1cs;

before(async () => {
  out = mkdtempSync(join(tmpdir(), 'zwa-circom-'));
  execFileSync(
    'circom',
    [`tests/circuits/${NAME}.circom`, '--wasm', '--r1cs', '--sym', '-l', 'node_modules', '-o', out],
    { cwd: ROOT, stdio: 'pipe' },
  );
  r1cs = parseR1cs(readFileSync(join(out, `${NAME}.r1cs`)));
  // circom emits CommonJS.
  const js = join(out, `${NAME}_js`);
  renameSync(join(js, 'witness_calculator.js'), join(js, 'witness_calculator.cjs'));
  const build = createRequire(import.meta.url)(join(js, 'witness_calculator.cjs')) as (
    wasm: Buffer,
  ) => Promise<WitnessCalculator>;
  calculator = await build(readFileSync(join(js, `${NAME}.wasm`)));
});
after(() => rmSync(out, { recursive: true, force: true }));

test('circom assigns public signals in the documented order', () => {
  const symbols = readFileSync(join(out, `${NAME}.sym`), 'utf8')
    .split('\n')
    .slice(0, 6)
    .map((line) => line.split(',').at(-1));
  assert.deepEqual(symbols, PROOF_INPUT_NAMES.map((name) => `main.${name}`));
});

for (const v of vectors.orders) {
  test(`witness reproduces the shared public inputs: ${v.name}`, async () => {
    const witness = await calculator.calculateWitness(
      toCircuitInput(v.inputs as ProofInputsV1),
      true,
    );
    assert.equal(witness[0], 1n);
    assert.deepEqual(witness.slice(1, 7).map(String), v.inputs);
  });
}

const base = vectors.orders[0].inputs as ProofInputsV1;
for (const [index, value, why] of [
  [0, '0', 'zero credential root'],
  [1, '0', 'zero policy root'],
  [2, (1n << 128n).toString(), 'high limb of 2^128'],
  [3, (1n << 128n).toString(), 'low limb of 2^128'],
  [4, (1n << 160n).toString(), 'recipient of 2^160'],
  [5, (1n << 64n).toString(), 'expiry of 2^64'],
  [4, '0', 'zero recipient'],
  [5, '0', 'zero expiry'],
] as const) {
  test(`constraints reject a ${why}`, async () => {
    const inputs = [...base] as ProofInputsV1;
    inputs[index] = value;
    await assert.rejects(calculator.calculateWitness(toCircuitInput(inputs), true));
  });
}

test('the largest and smallest values in range are accepted', async () => {
  const inputs = [...base] as ProofInputsV1;
  for (const [index, value] of [
    [2, '0'],
    [2, ((1n << 128n) - 1n).toString()],
    [3, '0'],
    [3, ((1n << 128n) - 1n).toString()],
    [4, '1'],
    [4, ((1n << 160n) - 1n).toString()],
    [5, '1'],
    [5, ((1n << 64n) - 1n).toString()],
  ] as const) {
    const changed = [...inputs] as ProofInputsV1;
    changed[index] = value;
    await calculator.calculateWitness(toCircuitInput(changed), true);
  }
});

test('the compiled constraints, not only the witness code, bind every public input', async () => {
  assert.equal(r1cs.publicInputs, 6);
  const witness = await calculator.calculateWitness(toCircuitInput(base), true);
  assert.equal(satisfies(r1cs, witness), true);
  const widths = [0n, 0n, 128n, 128n, 160n, 64n];
  widths.forEach((bits, i) => {
    const wire = i + 1;
    for (const delta of bits === 0n ? [1n] : [1n, 1n << bits]) {
      const forged = [...witness];
      forged[wire] = ((forged[wire] as bigint) + delta) % r1cs.prime;
      assert.equal(satisfies(r1cs, forged), false, `${PROOF_INPUT_NAMES[i]} + ${delta}`);
    }
  });
});

test('roots, recipient and expiry are constrained to be nonzero', () => {
  const nonzero = PROOF_INPUT_NAMES.filter((_, i) => provesNonzero(r1cs, i + 1));
  assert.deepEqual(nonzero, ['credentialRoot', 'policyRoot', 'recipient', 'orderExpiry']);
});
