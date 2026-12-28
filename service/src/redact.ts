/**
 * Removes private values before anything is logged or returned in an error.
 *
 * It keeps a short allowlist of harmless fields and replaces everything else, so
 * a field nobody thought about is hidden and not leaked.
 */
const SAFE_KEYS = new Set([
  'mode',
  'schema',
  'state',
  'status',
  'method',
  'code',
  'chainId',
  'direction',
  'policyVersion',
  'proofRevision',
  'canFund',
  'canExecute',
]);
export const REDACTED = '[redacted]';

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value !== 'object' || value === null) return REDACTED;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      if (typeof child === 'object' && child !== null) return [key, redact(child)];
      return [key, SAFE_KEYS.has(key) && isPlainWord(child) ? child : REDACTED];
    }),
  );
}

/** A safe key with a surprising value, such as a token pasted into `status`, is still hidden. */
function isPlainWord(value: unknown): boolean {
  if (typeof value === 'boolean' || typeof value === 'number') return true;
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,32}$/.test(value);
}

/** For free text such as an error message: hide long hex, tokens, Zcash addresses and URLs with credentials. */
export function redactText(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@/gi, `${REDACTED}@`)
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]*)?/g, REDACTED)
    .replace(/\b(?:0x)?[0-9a-fA-F]{40,}\b/g, REDACTED)
    .replace(/\b(?:u1|zs1|t1|t3)[A-Za-z0-9]{20,}\b/g, REDACTED);
}
