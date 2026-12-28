/**
 * Read a compiled .r1cs file and evaluate its constraints. Witness generation
 * alone cannot tell a constraint from an `assert`, which a malicious prover can
 * simply remove. Format: github.com/iden3/r1csfile.
 */
export type Combination = Map<number, bigint>;
export interface R1cs {
  prime: bigint;
  publicInputs: number;
  constraints: [Combination, Combination, Combination][];
}

const littleEndian = (bytes: Uint8Array): bigint =>
  bytes.reduceRight((value, byte) => (value << 8n) | BigInt(byte), 0n);

export function parseR1cs(file: Buffer): R1cs {
  if (file.toString('latin1', 0, 4) !== 'r1cs') throw new Error('not an r1cs file');
  const sections = new Map<number, Buffer>();
  let at = 12;
  for (let i = 0; i < file.readUInt32LE(8); i += 1) {
    const size = Number(file.readBigUInt64LE(at + 4));
    sections.set(file.readUInt32LE(at), file.subarray(at + 12, at + 12 + size));
    at += 12 + size;
  }
  const header = sections.get(1) as Buffer;
  const body = sections.get(2) as Buffer;
  const width = header.readUInt32LE(0);
  const prime = littleEndian(header.subarray(4, 4 + width));
  const publicInputs = header.readUInt32LE(4 + width + 8);
  const count = header.readUInt32LE(4 + width + 24);

  let offset = 0;
  const combination = (): Combination => {
    const terms: Combination = new Map();
    const length = body.readUInt32LE(offset);
    offset += 4;
    for (let i = 0; i < length; i += 1) {
      terms.set(body.readUInt32LE(offset), littleEndian(body.subarray(offset + 4, offset + 4 + width)));
      offset += 4 + width;
    }
    return terms;
  };
  const constraints: R1cs['constraints'] = [];
  for (let i = 0; i < count; i += 1) constraints.push([combination(), combination(), combination()]);
  if (offset !== body.length) throw new Error('unread constraint data');
  return { prime, publicInputs, constraints };
}

/** True when every constraint A * B = C holds. */
export function satisfies(r1cs: R1cs, witness: readonly bigint[]): boolean {
  const value = (terms: Combination) =>
    [...terms].reduce((sum, [wire, k]) => (sum + k * (witness[wire] as bigint)) % r1cs.prime, 0n);
  return r1cs.constraints.every(([a, b, c]) => {
    const difference = (value(a) * value(b) - value(c)) % r1cs.prime;
    return difference === 0n;
  });
}

/** A constraint k * wire * x = c with c a nonzero constant holds for no x when wire is 0. */
export function provesNonzero(r1cs: R1cs, wire: number): boolean {
  const only = (terms: Combination, expected: number) => terms.size === 1 && terms.has(expected);
  return r1cs.constraints.some(([a, b, c]) => (only(a, wire) || only(b, wire)) && only(c, 0));
}
