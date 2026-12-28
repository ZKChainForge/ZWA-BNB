/**
 * Error codes are shared with Solidity: every order code below is also the name
 * of a zero-argument custom error in shared/solidity/OrderV1.sol, and the vector
 * suite checks that both languages reject the same input for the same reason.
 */
export class ZwaError extends Error {
  readonly code: string;
  constructor(code: string, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.name = 'ZwaError';
    this.code = code;
  }
}

export function fail(code: string, detail?: string): never {
  throw new ZwaError(code, detail);
}
