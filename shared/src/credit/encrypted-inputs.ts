/**
 * What an issuer attests about encrypted inputs. PROVISIONAL: A01 has not run
 * the Zama runtime yet, so the domain type carries "Provisional" in its name and
 * cannot be mistaken for a frozen encoding.
 *
 * It relies on two facts, read from the published source of @fhevm/solidity
 * 0.14.9 and @fhevm/host-contracts 0.9.0 and not yet exercised by us:
 *  - an external handle is a bytes32 derived from the ciphertext;
 *  - an input proof binds handles to one user address, one contract and one chain.
 * This module treats a handle as an opaque 32-byte identifier. It neither builds
 * nor parses ciphertexts, handles or input proofs.
 */
import { concat, fromHex, keccak, keccakUtf8, parseNonzeroBytes32 } from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { defineStruct, f } from './struct.ts';

export interface EncryptionDomainV2 {
  /** Runtime and version label chosen by A01. */
  scheme: Hex;
  /** Chain whose FHE runtime validates the inputs. */
  hostChainId: string;
  /** The only contract allowed to consume the ciphertexts. */
  consumerContract: Hex;
  /** Address that the input proof names as the user: the direct caller of the consumer. */
  inputSubmitter: Hex;
  /** Identifies the FHE network key the values were encrypted under. */
  networkContext: Hex;
  /** Meaning and order of the inputs. */
  inputLayout: Hex;
}

export const ENCRYPTION_DOMAIN_V2 = defineStruct<EncryptionDomainV2>(
  'ZWAEncryptionDomainV2Provisional',
  'MalformedEncryptionDomain',
  {
    scheme: f.id('InvalidEncryptionDomain'),
    hostChainId: f.chainId('InvalidEncryptionDomain'),
    consumerContract: f.address('InvalidEncryptionDomain'),
    inputSubmitter: f.address('InvalidEncryptionDomain'),
    networkContext: f.id('InvalidEncryptionDomain'),
    inputLayout: f.id('InvalidEncryptionDomain'),
  },
);
export const encryptionDomainDigest = ENCRYPTION_DOMAIN_V2.digest;

/**
 * One encrypted 8-bit score class per history record, in sequence order,
 * superseded and excluded records included. See SCORE_CLASS.
 */
export const INPUT_LAYOUT_PROVISIONAL = keccakUtf8('zwa.credit-inputs.score-class-per-record.provisional');

/** keccak256 of the identifiers, concatenated in order. */
export function encryptedInputsDigest(identifiers: unknown): Hex {
  if (!Array.isArray(identifiers)) return fail('MalformedEncryptedInputs', 'expected an array');
  const parsed = identifiers.map((id) => parseNonzeroBytes32(id, 'MalformedEncryptedInputs'));
  if (new Set(parsed).size !== parsed.length) fail('MalformedEncryptedInputs', 'repeated identifier');
  return keccak(concat(...parsed.map(fromHex)));
}
