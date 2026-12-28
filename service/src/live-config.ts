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
  PROBE_INIT_CODE_HASH,
  SUPPORTED_CHAIN_IDS,
  TRADE_FEE_BPS,
  ZwaError,
} from '@zwa/shared';
import type { Hex } from '@zwa/shared';

export interface LiveConfig {
  mode: 'LIVE';
  chainId: '56' | '97';
  factory: Hex;
  initCodeHash: Hex;
  /** Read from the chain at startup. `treasury` is where the contracts send fees. */
  observed: { chainId: string; initCodeHash: string; treasury: string };
  settlementToken: Hex;
  /** Dedicated fee treasury. Mahesh supplies it; there is no default. */
  treasury: Hex;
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

/**
 * The fee treasury, checked before anything is deployed and again at startup. A
 * missing, malformed or placeholder address refuses. So does an address that
 * already has another job, because fees sent there would be mixed or stranded.
 */
export function assertTreasury(value: unknown, otherAddresses: readonly Hex[]): Hex {
  const treasury = realAddress(value, 'treasury');
  if (otherAddresses.includes(treasury)) refuse('the treasury must be a dedicated address');
  return treasury;
}

export function assertLiveConfig(config: LiveConfig): void {
  if (config.mode !== 'LIVE') refuse('mode must be LIVE');
  if (!SUPPORTED_CHAIN_IDS.includes(config.chainId)) refuse('unsupported chain');
  if (config.observed.chainId !== config.chainId) refuse('the RPC endpoint serves another chain');
  const factory = realAddress(config.factory, 'factory');
  const settlementToken = realAddress(config.settlementToken, 'settlementToken');
  if (factory === settlementToken) refuse('addresses must differ');
  const treasury = assertTreasury(config.treasury, [factory, settlementToken]);
  if (config.observed.treasury !== treasury) refuse('the contracts pay fees to another address');
  const hash = parseNonzeroBytes32(config.initCodeHash, 'UnsafeLiveConfig');
  if (hash === EMPTY_CODE_HASH || hash === PROBE_INIT_CODE_HASH) refuse('placeholder init code');
  if (config.observed.initCodeHash !== hash) refuse('the factory uses other init code');
  parseFieldRoot(config.policyRoot, 'UnsafeLiveConfig');
  if (BigInt(config.tradeFeeBps) !== TRADE_FEE_BPS) refuse('unapproved trade fee');
  if (BigInt(config.loanFeeBps) !== LOAN_FEE_BPS) refuse('unapproved loan fee');
  if (config.creditWaiverEnabled !== false) refuse('the credit interfaces are provisional');
}
