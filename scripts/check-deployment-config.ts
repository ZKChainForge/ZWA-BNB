/**
 * Refuse a deployment without a valid fee treasury. Offline: it reads environment
 * variables, sends nothing and signs nothing. Run it first in every deployment
 * procedure, and pass exactly the values it accepted to the deployment.
 *
 *   ZWA_TREASURY_ADDRESS       the dedicated treasury, supplied by Mahesh
 *   ZWA_SETTLEMENT_TOKEN       the settlement token on the target chain
 *
 * There is no default. A missing value fails. Both need the EIP-55 checksum form,
 * because a mistyped address without a checksum would lose fees for good.
 */
import { checksumAddress, normalizeAddress, ZwaError } from '@zwa/shared';
import type { Hex } from '@zwa/shared';
import { assertTreasury } from '../service/src/live-config.ts';

function checksummed(name: string): Hex {
  const value = process.env[name];
  const address = normalizeAddress(value, 'UnsafeLiveConfig');
  if (checksumAddress(address) !== value) throw new ZwaError('UnsafeLiveConfig', `${name}: no checksum`);
  return address;
}

try {
  const token = checksummed('ZWA_SETTLEMENT_TOKEN');
  const treasury = assertTreasury(checksummed('ZWA_TREASURY_ADDRESS'), [token]);
  console.log(`deployment config: treasury ${treasury}, settlement token ${token}`);
} catch (error) {
  if (!(error instanceof ZwaError)) throw error;
  console.error(`deployment refused: treasury or settlement token missing or unsafe (${error.message})`);
  process.exitCode = 1;
}
