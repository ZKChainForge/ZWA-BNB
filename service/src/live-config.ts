/**
 * Guard for the configuration of a LIVE service. Nothing in this repository is
 * live yet. The guard exists now so that a fixture or placeholder value cannot
 * reach a path that shows a customer an address to pay.
 */
import {
  EMPTY_CODE_HASH,
  LOAN_FEE_BPS,
  parseAddress,
  parseFieldRoot,
  parseNonzeroBytes32,
  TRADE_FEE_BPS,
  ZwaError,
} from '@zwa/shared';
import type { Hex } from '@zwa/shared';

/** keccak256 of the test probe in shared/vectors/create2-v1.json. */
export const PROBE_INIT_CODE_HASH: Hex =
  '0xfb9fb2e46931e8f1035a5e589b31d7d69ea44e15806b1c71dfee37cebbbf6b16';

export interface LiveConfig {
  mode: 'LIVE';
  chainId: '56' | '97';
  factory: Hex;
  initCodeHash: Hex;
  /** eth_chainId and the factory's own initCodeHash(), read at startup. */
  observed: { chainId: string; initCodeHash: string };
  settlementToken: Hex;
  feeRecipient: Hex;
  policyRoot: string;
  tradeFeeBps: number;
  loanFeeBps: number;
  /** Must stay false while Group B is provisional. */
  creditWaiverEnabled: boolean;
}

function refuse(reason: string): never {
  throw new ZwaError('UnsafeLiveConfig', reason);
}

/** 0xfafa..fa style addresses are used by every fixture and vector here. */
function realAddress(value: unknown, name: string): Hex {
  const address = parseAddress(value, 'UnsafeLiveConfig');
  if (/^0x([0-9a-f]{2})\1{19}$/.test(address) || BigInt(address) < 0x10000n) {
    refuse(`${name} is a placeholder address`);
  }
  return address;
}

export function assertLiveConfig(config: LiveConfig): void {
  if (config.mode !== 'LIVE') refuse('mode must be LIVE');
  if (config.chainId !== '56' && config.chainId !== '97') refuse('unsupported chain');
  if (config.observed.chainId !== config.chainId) refuse('the RPC endpoint serves another chain');
  const addresses = [
    realAddress(config.factory, 'factory'),
    realAddress(config.settlementToken, 'settlementToken'),
    realAddress(config.feeRecipient, 'feeRecipient'),
  ];
  if (new Set(addresses).size !== addresses.length) refuse('addresses must differ');
  const hash = parseNonzeroBytes32(config.initCodeHash, 'UnsafeLiveConfig');
  if (hash === EMPTY_CODE_HASH || hash === PROBE_INIT_CODE_HASH) refuse('placeholder init code');
  if (config.observed.initCodeHash !== hash) refuse('the factory uses other init code');
  parseFieldRoot(config.policyRoot, 'UnsafeLiveConfig');
  if (BigInt(config.tradeFeeBps) !== TRADE_FEE_BPS) refuse('unapproved trade fee');
  if (BigInt(config.loanFeeBps) !== LOAN_FEE_BPS) refuse('unapproved loan fee');
  if (config.creditWaiverEnabled !== false) refuse('the credit interfaces are provisional');
}
