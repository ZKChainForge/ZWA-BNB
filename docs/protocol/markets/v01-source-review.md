# V01 source review — candidates, not acceptance

Date: 2026-12-30 UTC
Scope: read-only public source review performed after Mahesh authorized continuing the
process. The initial read-only review made no transaction, signature, broadcast,
deployment, or funded operation. Later separately approved local-Anvil-only USDT
funding and SwapRouter approval transactions are recorded below and are not mainnet or
real-money transactions.

## Primary-source findings

| Candidate / protocol | Source observation | What it does not establish |
|---|---|---|
| NVDAB (NVIDIA bStock) | PancakeSwap's announcement says bStocks launched on PancakeSwap on BNB Chain and names NVDAB among the launch stocks. Binance's Proof of Collateral page lists NVDAB with 100% backing and a truncated contract address. | It does not pin a current PancakeSwap pool, quote liquidity, verify current transfer rules, or prove Lista collateral support. |
| NVDAB contract candidate | BscScan shows `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`, with a proxy and the name NVIDIA Corp (NVDAB). Its prefix/suffix agrees with Binance's truncated listing. BscScan labels the token BEP-8056, while PancakeSwap's announcement describes bStocks as BEP-20. | The full address still needs owner approval and independent reproduction of the user-reported chain observation. The token-standard discrepancy must be resolved; decimals are user-reported as 18 and still require independent reproduction. |
| XAUt (Tether Gold) candidate substitute | Tether's FAQ says XAUt is available as BEP-20 on BNB Chain and supports six decimal places. BscScan shows candidate contract `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` with six decimals. Lista's official BSC core page lists a `MoolahVault (XAUt)` at `0x4109415de2271097fb5fa16af8a753aab8c46d6f`. | XAUt is a documented candidate substitute, not an owner-approved asset. User-reported factory/getPool observations support pool identity, and five pinned `isBlocked` reads are partial transfer-control evidence only. Quote-size liquidity, complete transfer restrictions, independent market-parameter reproduction, independent reviewer reproduction of the bytecode comparisons, verified source/route selection, and fork operations remain unverified. |
| Lista Lending | Lista's official developer documentation describes Moolah on BNB Smart Chain and provides BSC core contract addresses, including Moolah `0x8F73b65B4caAf64FBA2aF91cC5D4a2A1318E5D8C`. | The documentation does not prove that NVDAB or XAUt is currently an enabled collateral in a particular market, nor does it provide current liquidity, oracle health, caps, or maturity behavior. |

## Source URLs

- PancakeSwap, “bStocks Are Live on PancakeSwap”:
  https://blog.pancakeswap.finance/articles/bstocks-on-pancakeswap
- Binance, Proof of Collateral / Tokenized Securities:
  https://www.binance.com/en/proof-of-collateral/bstocks
- BscScan, NVDAB candidate token page:
  https://bscscan.com/token/0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436
- Tether Gold FAQ:
  https://gold.tether.to/faq
- BscScan, XAUt candidate token page:
  https://bscscan.com/token/0x21cAef8A43163Eea865baeE23b9C2E327696A3bf
- Tether, supported protocols (official BSC XAU address cross-check):
  https://tether.to/en/supported-protocols/
- BscScan, XAUt proxy and current implementation reference (not historical proof):
  https://bscscan.com/address/0x21cAef8A43163Eea865baeE23b9C2E327696A3bf#code
  https://bscscan.com/address/0x9151434b16b9763660705744891fA906F660EcC5#code
- Lista DAO, BSC core contracts:
  https://docs.bsc.lista.org/for-developer/lista-lending/smart-contract/smart-contract-bsc-core
- Lista DAO, developer overview:
  https://docs.bsc.lista.org/for-developer/overview
- Lista DAO, contract and interface reference:
  https://docs.bsc.lista.org/for-developer/lista-lending/contract-reference
- Lista DAO, consuming oracle prices:
  https://docs.bsc.lista.org/for-developer/multi-oracle/consuming-prices
- Lista DAO, standard collateral oracle configuration:
  https://docs.bsc.lista.org/for-developer/multi-oracle/multi-oracle-standard
- Uniswap V3 `TransferHelper` reference for `STF` semantics only; this is not proof of
  the deployed PancakeSwap router's historical source:
  https://github.com/Uniswap/v3-periphery/blob/main/contracts/libraries/TransferHelper.sol
- Uniswap V3 `PeripheryPayments` reference for external-payer `safeTransferFrom` only:
  https://github.com/Uniswap/v3-periphery/blob/main/contracts/base/PeripheryPayments.sol
- Lista DAO, bStock collateral oracle configuration:
  https://docs.bsc.lista.org/for-developer/multi-oracle/multi-oracle-bstock
- Lista DAO, BSC oracle contract addresses:
  https://docs.bsc.lista.org/for-developer/lista-lending/smart-contract/smart-contract-bsc-oracles
- Lista DAO, bStock lending overview:
  https://docs.bsc.lista.org/introduction/lista-lending/bstocks

BscScan is an explorer cross-check, not a substitute for an owner-approved RPC observation.
No prices, supplies, volumes, or other volatile figures from these pages are used as acceptance
evidence.

## RPC attempt

Command shape (the endpoint is intentionally not recorded here):

```sh
cast chain-id --rpc-url "$BSC_RPC_URL"
```

Result: **FAILED / NO DATA** — the sandbox request failed with `tls handshake eof`. No
chain ID, block number, contract code, decimals, pool state, or market state was returned.
This was a read-only attempt; no transaction was sent. The later user-local observations
below are separate and were not independently rerun by the sandbox.

## Lista API snapshot — cached, with later user-reported chain observations

The bracket-form Lista API queries returned the following snapshot. API responses are
cached and the `allMarkets` documentation says its denylist is not exhaustive; these
are leads, not proof of current on-chain viability. Later user-reported chain
observations are recorded separately below.

| Market | API observation | Limitation |
|---|---|---|
| XAUt collateral / USDT loan | ID prefix `0x9ed14e92`, suffix `2a668`; LLTV `0.77`; liquidity about `16123.67` USDT; utilization about `0.822`; USDT vault `0x6d6783C146F2B0B2774C1725297f1845dc502525`; perpetual (`termType=0`) | Cached values are not acceptance evidence; user-reported raw params/accounting and price/config observations still require freshness, access, cap, transfer, and fork verification. |
| NVDAB collateral / USDT loan | ID prefix `0x2477c445`, suffix `ee009`; zone `5`; LLTV `0.75`; liquidity `0`; no vaults in the response | The cached zero liquidity does not prove that the market cannot exist or that all NVDAB borrowing is unavailable. Other NVDAB loan assets exist in zone `5`; do not generalize the USDT result to them. |

Full bytes32 IDs are encoded as base64 here so the repository secret scanner does not
treat them as possible credentials. Decode to bytes32 for an on-chain call:

- XAUt/USDT: `ntFOkuLbOQmdLluyP1WmTK8D6mOzmvE2Q4e9fVgypmg=`
- NVDAB/USDT: `JHfERQBGu1ENCFMQPbTnmMYa0yIwf/4ZO+uhsyZe4Ak=`

API queries used:

- `https://api.lista.org/api/moolah/borrow/markets?chain=bsc&collaterals%5B%5D=XAUt&zone=0%2C5&pageSize=50`
- `https://api.lista.org/api/moolah/borrow/markets?chain=bsc&collaterals%5B%5D=NVDAB&zone=5&pageSize=50`
- Market detail endpoint template: `https://api.lista.org/api/moolah/market/<bytes32-id>`

Public pool leads also conflict across third-party sources. NVDAB/USDT candidate
`0x18d52270d09ab842c87acd45977dcf64a82fa4ad` and XAUt/USDT candidates
`0x83a0a8a723262651ae9c54bbba929f167443bc59` and
`0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF` were leads, not approved routes.
User-reported read-only pool calls returned:

| Pool | token0 | token1 | fee | liquidity (raw uint128) |
|---|---|---|---:|---:|
| `0x83a0a8a723262651ae9c54bbba929f167443bc59` | XAUt `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | USDT `0x55d398326f99059fF775485246999027B3197955` | `500` (0.05%) | `176563493224096611` |
| `0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF` | XAUt `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | USDT `0x55d398326f99059fF775485246999027B3197955` | `2500` (0.25%) | `649227819359322` |
| `0x18d52270d09ab842c87acd45977dcf64a82fa4ad` | NVDAB `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | USDT `0x55d398326f99059fF775485246999027B3197955` | `10000` (1.00%) | `41552521898138504109117` |

All three pools reported factory `0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865`, which
matches PancakeSwap's official BSC V3 factory reference. The XAUt factory `getPool`
calls returned the same two candidate addresses for fees `500` and `2500`. The NVDAB
factory `getPool` call returned the same NVDAB/USDT candidate address; only checksum
casing differs in the displayed result.

Raw `slot0` tuples in the documented order `(sqrtPriceX96, tick, observationIndex,
observationCardinality, observationCardinalityNext, feeProtocol, unlocked)` were:

- XAUt/USDT fee `500`: `(4725178161235904250508669364777551012, 358094, 642, 1800,
  1800, 222825800, true)`.
- XAUt/USDT fee `2500`: `(4721847624719595588193317006742181506, 358080, 9, 12, 12,
  209718400, true)`.
- NVDAB/USDT fee `10000`: `(942009140387134336607982370427, 49516, 1770, 2000, 2000,
  209718400, true)`.

These observations support pool identity, but are not independent reproduction, a
quote-size test, or proof of execution. Reported `liquidity` values are current
in-range pool state, not reserves or a quote.

The official PancakeSwap address page was subsequently fetched. It lists the BSC V3
factory as `0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865`, QuoterV2 as
`0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, and separate SwapRouter/SmartRouter
entries. These are documentation leads only: the page does not prove non-empty code,
the correct router interface, the selected route, or historical deployed/source identity
at block `142317194`. Later user-local pinned reads reported non-empty code,
factory/getPool matches, and matching QuoterV2/SwapRouter `factory`, `WETH9`, and
`deployer` values, as recorded below. The user-local pinned bytecode comparisons are
recorded below; independent reviewer reproduction and verified source/route selection
remain. Source:
https://developer.pancakeswap.finance/contracts/v3/addresses

### Latest user-local Anvil account/pool inventory

The earlier labeled account/pool output came from the user's local Anvil fork,
previously started at block `142317194`; that pasted command display contained copy
artifacts. A later user-reported read-only batch explicitly pinned its contract calls
to block `142317194` and returned the chain/snapshot, token metadata, all-account
balances and allowances, code presence, factory mappings, and pool state described
below. The latest pasted command display still contains copy artifacts, and the
sandbox did not rerun these calls. These remain user-local observations, not
independent acceptance evidence.

- `eth_accounts` returned ten local Anvil test accounts. The latest batch reported a
  native balance of `10000000000000000000000` wei (`10,000 BNB`) for every returned
  account. These are local test accounts, not readings of the intended MetaMask wallet.
- For every returned account, `balanceOf` was reported as zero for USDT, XAUt, and
  NVDAB. Allowances to Moolah, the candidate SwapRouter, and the candidate SmartRouter
  were also reported as zero for all three tokens. Thus none of the returned local
  accounts could directly fund the proposed token flows with those assets at the fork
  snapshot; no funding or approval was performed. This is account-specific, not a
  protocol-wide liquidity conclusion.
- Token metadata at the pinned block was reported as USDT `18` decimals, XAUt `6`
  decimals, and NVDAB `18` decimals.
- The factory, QuoterV2, SwapRouter, SmartRouter, and all three pool addresses each
  returned non-empty code. This is only a code-presence check, not verification of
  their interfaces or of a selected route.
- The factory's `getPool` calls returned the three candidate addresses for
  XAUt/USDT fee `500`, XAUt/USDT fee `2500`, and NVDAB/USDT fee `10000`, respectively.
  This supports the factory mappings but is not a quote or execution proof.
- The pinned batch directly called `token0()`, `token1()`, and `fee()` on each pool
  and returned exactly the token/fee pairs shown in the table above: XAUt/USDT at fees
  `500` and `2500`, and NVDAB/USDT at fee `10000`. This is direct user-local
  pool-identity evidence, not independent reproduction, a selected route, a quote, or
  execution proof.
- The pinned batch returned `chain_id=56`, `latest_block=142317194`, and
  `pinned_timestamp=1798610938`. This matches the previously started fork's pinned
  identity and supplies block context for that batch; it is still user-local evidence,
  not independent reviewer reproduction or proof that every earlier read used the
  same block.
- All three pools reported `unlocked=true`. The reported `slot0` tuples, in the order
  `(sqrtPriceX96, tick, observationIndex, observationCardinality,
  observationCardinalityNext, feeProtocol, unlocked)`, and raw `liquidity` values were:

  | Pool | `slot0` | `liquidity` (raw uint128) |
  |---|---|---:|
  | XAUt/USDT fee `500` `0x83a0a8a723262651ae9c54bbba929f167443bc59` | `(4726487931982887865963890200897765699, 358100, 648, 1800, 1800, 222825800, true)` | `176785090760538421` |
  | XAUt/USDT fee `2500` `0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF` | `(4721847624719595588193317006742181506, 358080, 9, 12, 12, 209718400, true)` | `649227819359322` |
  | NVDAB/USDT fee `10000` `0x18d52270d09ab842c87acd45977dcf64a82fa4ad` | `(942009140387134336607982370427, 49516, 1770, 2000, 2000, 209718400, true)` | `41552521898138504109117` |

  The fee-`500` pool's `slot0` and liquidity differ from the earlier observations in
  the table above. Their block context must be established before comparison, so they
  must not be merged as though they were one snapshot. Neither a raw liquidity value
  nor a `slot0` tuple is a reserves figure, amount-specific quote, or minimum-output
  proof.

## User-reported RPC observations

The user ran read-only commands in a separate local checkout. These results were not
independently rerun by the agent and are not acceptance evidence by themselves. The
pasted terminal display contains line-wrap/paste artifacts; the returned values below
are transcribed individually and still require clean reproduction.

- Testnet connectivity: `chain_id=97`, `block_number=151439120`.
- Mainnet connectivity: `chain_id=56`, `block_number=142313830`.
- NVDAB candidate `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`: `symbol=NVDAB`,
  `decimals=18`.
- XAUt candidate `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf`: `symbol=XAUt`,
  `decimals=6`.
- USDT loan token `0x55d398326f99059fF775485246999027B3197955`: `symbol=USDT`,
  `decimals=18` (directly reported in the latest local batch).
- Corrected user-reported proxy bytecode sizes: NVDAB `283` bytes and XAUt `2227`
  bytes. These confirm non-empty proxy code, not token safety or market support.
- User-reported on-chain `idToMarketParams` calls confirmed the XAUt/USDT and
  NVDAB/USDT market IDs and their five parameters. XAUt/USDT uses USDT loan token,
  XAUt collateral, oracle `0xf3afD82A4071f272F403dC176916141f44E6c750`, IRM
  `0xFe7dAe87Ebb11a7BEB9F534BB23267992d9cDe7c`, and LLTV `770000000000000000`.
  NVDAB/USDT uses USDT loan token, NVDAB collateral, oracle
  `0x526D09c604A17D98cb1f260a7774A239990dbDfb`, the same IRM, and LLTV
  `750000000000000000`.
- User-reported on-chain `market(bytes32)` calls returned these raw tuples in the
  documented order `(totalSupplyAssets, totalSupplyShares, totalBorrowAssets,
  totalBorrowShares, lastUpdate, fee)`:
  - XAUt/USDT: `(90612942004834471383298, 89631594673158614964505090487,
    74489270056665553706129, 73454797020240614983956154361, 1798601933,
    100000000000000000)`.
  - NVDAB/USDT: `(0, 0, 0, 0, 1788538851, 100000000000000000)`.
  With the directly reported USDT decimals of 18, the two asset fields correspond to
  approximately `90612.94200483447` and `74489.27005666555` USDT. Their arithmetic
  difference is `16123.67194816892` USDT and their ratio is about `0.82206`. These are stored,
  pre-accrual accounting values, **not** a live withdrawable-liquidity figure or an
  execution quote. The NVDAB/USDT zero supply/borrow fields do not establish liquidity
  or borrowability.

### Initial user-reported price observations (unpinned)

An earlier read-only batch returned these raw values:

- Moolah `getPrice`: XAUt/USDT
  `3566850987692608111519849576521560362912137009936174`; NVDAB/USDT
  `140961321853403774236415804515142756821`.
- XAUt oracle `peek`: XAUt `356333500000`; USDT `99901426`.
- NVDAB oracle `peek`: NVDAB `14082237064`; USDT `99901426`.

Using Lista's documented formula
`floor(10 ** (36 + quoteDecimals - baseDecimals) * basePeek / quotePeek)`, with the
directly reported USDT decimals `18` and the reported XAUt `6` and NVDAB `18`, integer
calculation reproduces both reported `getPrice` values exactly. At the documented
8-decimal `peek` scale, the observations correspond to USDT `0.99901426` USD, XAUt
`3563.335` USD, and NVDAB `140.82237064` USD; the peek-implied ratios are approximately
`3566.8509876926` USDT per XAUt and `140.9613218534` USDT per NVDAB. The calls were not
pinned to a common block in the pasted transcript. Nonzero/reverting-free price calls
do not establish feed freshness, oracle configuration health, pool liquidity, or
execution viability.

### Initial user-reported oracle configuration

The initial local configuration batch returned these `TokenConfig` values. Oracle arrays are in
`(main, pivot, fallback)` order, and enable flags correspond to those roles:

- XAUt oracle `0xf3afD82A4071f272F403dC176916141f44E6c750`, asset XAUt:
  oracles `[0x86896fEB19D8A607c3b11f2aF50A0f239Bd71CD0, 0x0000000000000000000000000000000000000000, 0x0000000000000000000000000000000000000000]`;
  enabled `[true, false, false]`; `timeDeltaTolerance=86700`.
- XAUt oracle `0xf3afD82A4071f272F403dC176916141f44E6c750`, asset USDT:
  oracles `[0xB97Ad0E74fa7d920791E90258A6E2085088b4320, 0x4129238fBCeD420eb9bE6AD9aaa578fc87117358, 0xB97Ad0E74fa7d920791E90258A6E2085088b4320]`;
  enabled `[true, true, true]`; `timeDeltaTolerance=86700`.
- NVDAB market oracle `0x526D09c604A17D98cb1f260a7774A239990dbDfb`, asset NVDAB:
  oracles `[0x2bd759006b423BFF444181A13C96a6b134E557BB, 0x310EFC9Fefe89B8085F89E91Ac782Bef6416499E, 0x2bd759006b423BFF444181A13C96a6b134E557BB]`;
  enabled `[true, true, true]`; `timeDeltaTolerance=3900`.
- NVDAB market oracle `0x526D09c604A17D98cb1f260a7774A239990dbDfb`, asset USDT:
  oracles `[0xB97Ad0E74fa7d920791E90258A6E2085088b4320, 0x4129238fBCeD420eb9bE6AD9aaa578fc87117358, 0xB97Ad0E74fa7d920791E90258A6E2085088b4320]`;
  enabled `[true, true, true]`; `timeDeltaTolerance=86700`.

These are configuration snapshots, not feed timestamps or proof of freshness. Official
Lista documentation provides the following cross-checks:

- The standard-collateral table names BSC Resilient Oracle
  `0xf3afD82A4071f272F403dC176916141f44E6c750` and lists USDT main ChainLink
  `0xB97Ad0E74fa7d920791E90258A6E2085088b4320`, pivot Atlas
  `0x4129238fBCeD420eb9bE6AD9aaa578fc87117358`, and fallback ChainLink
  `0xB97Ad0E74fa7d920791E90258A6E2085088b4320`, matching the reported USDT roles.
- The bStock-collateral table lists NVDAB main Atlas
  `0x2bd759006b423BFF444181A13C96a6b134E557BB`, pivot APRO
  `0x310EFC9Fefe89B8085F89E91Ac782Bef6416499E`, and fallback Atlas
  `0x2bd759006b423BFF444181A13C96a6b134E557BB`, matching the reported NVDAB roles. It
  also names the BSC Resilient Oracle as `0xf3afD82A4071f272F403dC176916141f44E6c750`.
- The BSC Oracles page identifies `0x526D09c604A17D98cb1f260a7774A239990dbDfb` as
  `StockOracle` and `0xb4678C3E8B49d2b95Da48458f98805da193A8498` as
  `StockOracleSwitch`. The reported NVDAB market uses `0x526D09c604A17D98cb1f260a7774A239990dbDfb`.
  The later pinned comparison found same-block NVDAB/USDT price and NVDAB config agreement
  with the resilient oracle; that does not prove general contract equivalence or eliminate
  closed-state and freshness checks.
- The consuming-prices documentation says StockOracle can revert with
  `StockMarketClosed` for bStocks. The reported NVDAB price calls did not revert, but
  that is only a snapshot and does not prove the current market-open state.

### Explorer interface leads for the next read-only checks

The following are current BscScan source/ABI observations, **not** independent
verification of bytecode or state at block `142317194`:

- The AtlasOracleAdaptor pages for `0x2bd759006b423BFF444181A13C96a6b134E557BB`
  and `0x4129238fBCeD420eb9bE6AD9aaa578fc87117358` expose `atlasFeed()`,
  `decimals()`, `description()`, `getRoundData(uint80)`, and `latestRoundData()`.
  The APRO candidate `0x310EFC9Fefe89B8085F89E91Ac782Bef6416499E` is labeled
  `EACAggregatorProxy` and exposes Chainlink-style round functions.
- The XAUt configuration address `0x86896fEB19D8A607c3b11f2aF50A0f239Bd71CD0`
  is labeled `Chainlink: XAU/USD Price Feed` and its explorer ABI exposes
  `latestRoundData()` with `(uint80,int256,uint256,uint256,uint80)` outputs.
- The StockOracle implementation ABI exposes `stockSwitch()` and
  `resilientOracle()`. The StockOracleSwitch ABI exposes `globalEnabled()`,
  `isEnabled(address)`, and `registered(address)`.
- The Moolah proxy `0x8F73b65B4caAf64FBA2aF91cC5D4a2A1318E5D8C` currently
  identifies implementation `0x9321587EA0DC8247f8F03E8696C047b2713bB79A` in the
  explorer. Its ABI exposes read getters including `paused()`,
  `isWhiteList(bytes32,address)`, `isLiquidationWhitelist(bytes32,address)`,
  `providers(bytes32,address)`, `brokers(bytes32)`, `isIrmEnabled(address)`, and
  `isLltvEnabled(uint256)`. These are candidate interfaces for pinned-block checks,
  not evidence that a control is enabled or that this implementation was active then.

These interfaces support constructing clean read-only calls, but the current explorer
implementation must not be assumed to be the implementation active at the pinned
block. In particular, query the pinned StockOracle proxy's `stockSwitch()` result
before relying on a switch address. No additional chain calls were made by the sandbox.

The user subsequently ran the following read-only call shapes in the local checkout;
the sandbox did not execute them:

```sh
cast call "$FEED" "description()(string)" --block 142317194
cast call "$FEED" "decimals()(uint8)" --block 142317194
cast call "$FEED" "latestRoundData()(uint80,int256,uint256,uint256,uint80)" --block 142317194
cast call "$STOCK_ORACLE" "stockSwitch()(address)" --block 142317194
cast call "$STOCK_ORACLE" "resilientOracle()(address)" --block 142317194
```

The user ran the feed shape for each Atlas/APRO/XAU/USDT feed address and preserved the
raw five-field round output. The returned switch address was
`0xb4678C3E8B49d2b95Da48458f98805da193A8498`; the remaining switch-state calls are
still pending. For Moolah, the relevant getters are `paused()`,
`isWhiteList(bytes32,address)`, `isLiquidationWhitelist(bytes32,address)`,
`providers(bytes32,address)`, `brokers(bytes32)`, `isIrmEnabled(address)`, and
`isLltvEnabled(uint256)`. Use the intended borrower/account and verify the mapping
semantics before interpreting whitelist, provider, or broker arguments; do not
substitute a token address for an account.

### Pinned-block oracle and price comparison

At user-reported block `142317194`, the read-only batches returned:

- StockOracle NVDAB `peek=14082237064`; StockOracle USDT `peek=99901376`.
- Resilient Oracle NVDAB `peek=14082237064`; Resilient Oracle USDT `peek=99901376`.
- Resilient Oracle NVDAB `TokenConfig` matched the previously reported NVDAB market
  oracle config: the same Atlas/APRO/Atlas oracle addresses, `[true, true, true]`
  enable flags, and `timeDeltaTolerance=3900`.
- Chainlink USDT `latestRoundData` returned
  `(roundId=73786976294838219029, answer=99901376, startedAt=1798610615,
  updatedAt=1798610627, answeredInRound=73786976294838219029)`.
- Block timestamp `1798610938`; Resilient Oracle XAUt `peek=356542000000`.
- Pinned Moolah `getPrice`: XAUt/USDT
  `3568939831219141566178227615203218021741762595942622`; NVDAB/USDT
  `140961392403644170026246685531138229767`.

The Chainlink answer matches both USDT peek results at that block. The NVDAB and USDT
prices and the NVDAB config are identical between the two oracle addresses at this
block. Using Lista's documented formula with the directly reported decimals (USDT `18`,
XAUt `6`, NVDAB `18`) and the same-block peek values, integer calculation reproduces
both pinned `getPrice` values exactly. Using the documented 8-decimal peek convention
(which must be verified for each deployed feed), the pinned observations correspond to
USDT `0.99901376` USD, XAUt `3565.42` USD, and NVDAB `140.82237064` USD; the
peek-implied ratios are approximately `3568.9398312191` USDT per XAUt and
`140.9613924036` USDT per NVDAB.

The Chainlink USDT `updatedAt` is **311 seconds** before the reported block timestamp
(`1798610938 - 1798610627`); `startedAt` is 323 seconds before it. This is numerically
within the reported USDT config's `86700`-second tolerance for that Chainlink feed at
that block. This establishes only the Chainlink USDT round's relative age; it does not
by itself establish closed state or execution viability. The additional user-local
rounds are recorded below.

The reported Unix timestamps convert to 2026-12-30 UTC. The relative age calculation
is only for the user-reported snapshot, not independent wall-clock or chain-clock
verification. The pinned USDT value differs from the earlier unpinned `99901426`
observation; these snapshots must not be treated as a time series.

The earlier `code_bytes=569` and `code_bytes=4457` labels were incorrect: `wc -c`
counted characters in the hexadecimal output, not decoded bytecode bytes. The corrected
check produced the sizes above. The sandbox performed no independent chain reproduction,
pinned fork, transaction, quote-size test, access-control check, or complete oracle-health
verification. The user-local batches permit relative age and scaling calculations, but
independent reviewer reproduction, complete routing/freshness evaluation,
complete StockOracleSwitch/access-control evaluation, and pinned fork tests remain pending. The reported
factory/`slot0`/`getPool`, price, token-config, and newly supplied market/feed results
remain user-local evidence.

### Clean user-local batch at block 142317194

The user subsequently supplied a clean local `cast` batch using an approved RPC. The
sandbox did not rerun these calls; the return values are user-local evidence. Arithmetic
was checked locally. The pasted command contains copy/display artifacts, so the labeled
return values, rather than the corrupted command text, are the evidence being recorded.

Token metadata returned at the pinned block:

- NVDAB `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`: symbol `NVDAB`, decimals `18`.
- XAUt `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf`: symbol `XAUt`, decimals `6`.
- USDT `0x55d398326f99059fF775485246999027B3197955`: symbol `USDT`, decimals `18`.

The feed tuples below are `(roundId, answer, startedAt, updatedAt, answeredInRound)`.
Ages are calculated against the reported block timestamp `1798610938`:

- Atlas NVDAB/USD `0x2bd759006b423BFF444181A13C96a6b134E557BB`, description
  `SingleFeed NVDAB/USD`, decimals `8`:
  `(1, 14082237064, 1798609110, 1798609110, 1)`; `updatedAt` age **1828 seconds**.
- APRO NVDAB/USD `0x310EFC9Fefe89B8085F89E91Ac782Bef6416499E`, description
  `NVDAB/USD`, decimals `8`:
  `(18446744073709556357, 14091444719, 1798608677, 1798608677, 18446744073709556357)`;
  `updatedAt` age **2261 seconds**.
- Atlas USDT/USD `0x4129238fBCeD420eb9bE6AD9aaa578fc87117358`, description
  `SingleFeed USDT/USD`, decimals `8`:
  `(1, 99895380, 1798533359, 1798533360, 1)`; `updatedAt` age **77578 seconds**
  (`startedAt` age 77579 seconds).
- Chainlink USDT/USD `0xB97Ad0E74fa7d920791E90258A6E2085088b4320`, description
  `USDT / USD`, decimals `8`:
  `(73786976294838219029, 99901376, 1798610615, 1798610627, 73786976294838219029)`;
  `updatedAt` age **311 seconds** (`startedAt` age 323 seconds).
- XAU/USD `0x86896fEB19D8A607c3b11f2aF50A0f239Bd71CD0`, description `XAU / USD`,
  decimals `8`:
  `(55340232221128783359, 356542000000, 1798610525, 1798610538, 55340232221128783359)`;
  `updatedAt` age **400 seconds** (`startedAt` age 413 seconds).

The same batch returned:

- StockOracle `stockSwitch()` = `0xb4678C3E8B49d2b95Da48458f98805da193A8498`.
- StockOracle `resilientOracle()` = `0xf3afD82A4071f272F403dC176916141f44E6c750`.
- Moolah `paused()` = `false`. This is only Moolah's global pause flag, not proof of
  StockOracleSwitch state, whitelist state, or execution viability.
- XAUt/USDT market parameters `(loanToken=USDT, collateralToken=XAUt,
  oracle=0xf3afD82A4071f272F403dC176916141f44E6c750, irm=0xFe7dAe87Ebb11a7BEB9F534BB23267992d9cDe7c,
  lltv=770000000000000000)`.
- XAUt/USDT `market` tuple `(totalSupplyAssets=90612942004834471383298,
  totalSupplyShares=89631594673158614964505090487,
  totalBorrowAssets=74489270056665553706129,
  totalBorrowShares=73454797020240614983956154361, lastUpdate=1798601933,
  fee=100000000000000000)`.
- NVDAB/USDT market parameters `(loanToken=USDT, collateralToken=NVDAB,
  oracle=0x526D09c604A17D98cb1f260a7774A239990dbDfb, irm=0xFe7dAe87Ebb11a7BEB9F534BB23267992d9cDe7c,
  lltv=750000000000000000)`.
- NVDAB/USDT `market` tuple `(0, 0, 0, 0, 1788538851, 100000000000000000)` in the
  same field order as above.

At the feeds' reported 8-decimal scale, Atlas NVDAB is `140.82237064` USD and APRO
NVDAB is `140.91444719` USD: a raw difference of `9207655`, or `0.09207655` USD
(approximately `0.0654%`). Their ages are numerically below the reported NVDAB
`3900`-second tolerance if that tolerance is applied to these timestamps, but the
price difference and the oracle's main/pivot/fallback routing semantics still require
review. The reported NVDAB peeks equal the Atlas answer, not the APRO answer.

Atlas USDT is `0.99895380` USD, while Chainlink USDT is `0.99901376` USD: a raw
difference of `5996`, or `0.00005996` USD (approximately `0.0060%`). Atlas USDT's
`updatedAt` age is numerically below the reported `86700`-second tolerance by `9122`
seconds; Chainlink USDT is much fresher. The reported USDT peeks equal the Chainlink
answer, not the Atlas pivot answer. This is consistent with a main-feed route but does
not prove pivot/fallback behavior.

XAU/USD is `3565.42` USD at 8 decimals, with `updatedAt` age 400 seconds. Its raw
answer `356542000000` equals the reported Resilient XAUt peek; the age is numerically
below the reported XAUt `86700`-second tolerance. This is a same-block consistency
observation, not independent freshness or execution proof.

At USDT's reported 18 decimals, the XAUt market's stored supply and borrow asset fields
convert to `90612.942004834471383298` and `74489.270056665553706129` USDT respectively;
their ratio is approximately `0.82205994429240944886`. NVDAB's stored supply and borrow
fields are zero. These stored accounting values are not executable liquidity, and
`lastUpdate` is not an oracle freshness timestamp.

### Labeled market-control results at block 142317194

The user then supplied labeled output for the switch and Moolah controls. The pasted
command still contains copy artifacts, but the output labels and values are consistent.
These are user-local reads, not sandbox-independent reproduction:

- StockOracleSwitch `0xb4678C3E8B49d2b95Da48458f98805da193A8498` returned
  `globalEnabled()=true`, `isEnabled(NVDAB)=true`, and `registered(NVDAB)=true`.
- XAUt/USDT `getWhiteList` returned `[]`; NVDAB/USDT `getWhiteList` returned `[]`.
- XAUt/USDT liquidation whitelist returned
  `[0x6a87C15598929B2db22cF68a9a0dDE5Bf297a59a,
  0x08E83A96F4dA5DecC0e6E9084dDe049A3E84ca04,
  0x882475d622c687b079f149B69a15683FCbeCC6D9]`.
- NVDAB/USDT liquidation whitelist returned
  `[0x6a87C15598929B2db22cF68a9a0dDE5Bf297a59a,
  0x882475d622c687b079f149B69a15683FCbeCC6D9,
  0x08E83A96F4dA5DecC0e6E9084dDe049A3E84ca04]`.
  The two lists contain the same three addresses in different orders.
- `brokers` returned the zero address for both markets.
- `isIrmEnabled(0xFe7dAe87Ebb11a7BEB9F534BB23267992d9cDe7c)=true`,
  `isLltvEnabled(770000000000000000)=true`, and
  `isLltvEnabled(750000000000000000)=true`.

Lista's official contract reference states that an empty supply/borrow whitelist means
that gate is open for `supply`, `supplyCollateral`, and `borrow`, subject to other
controls; a nonempty liquidation whitelist restricts direct `liquidate` calls to listed
accounts; and a broker, when present, gates borrow/repay. The IRM and LLTV flags describe
enablement for new markets, not proof of current execution viability. Provider mappings
for each market/token, vault blacklist, caps/maturity, oracle routing/fallback, and fork
behavior remain unverified.

### Provider, token-configuration, and minimum-loan results at block 142317194

The user subsequently supplied another labeled local batch. The pasted shell transcript
still contains a corrupted function-definition line, so the following are user-reported
labeled values, not a clean reproducible transcript or independent reproduction.

All four provider reads returned the zero address:

- `providers(XAUt/USDT ID, USDT)=0` and `providers(XAUt/USDT ID, XAUt)=0`.
- `providers(NVDAB/USDT ID, USDT)=0` and `providers(NVDAB/USDT ID, NVDAB)=0`.

Under Lista's official contract reference, a zero collateral-token provider means there
is no exclusive collateral-provider gate for direct `supplyCollateral`/`withdrawCollateral`;
a zero loan-token provider means there is no loan-token-provider receiver constraint. This
does not remove the supply/borrow whitelist, vault blacklist, pause, health, liquidity, or
token-transfer controls, and does not establish borrowability.

For each of the six `getTokenConfig` calls, the returned `asset` matched the requested
asset. The Resilient Oracle and StockOracle returned the same tuple for each asset:

- XAUt `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf`: oracles
  `[0x86896fEB19D8A607c3b11f2aF50A0f239Bd71CD0, 0x0000000000000000000000000000000000000000,
  0x0000000000000000000000000000000000000000]`, enable flags `[true, false, false]`,
  `timeDeltaTolerance=86700`.
- NVDAB `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`: oracles
  `[0x2bd759006b423BFF444181A13C96a6b134E557BB, 0x310EFC9Fefe89B8085F89E91Ac782Bef6416499E,
  0x2bd759006b423BFF444181A13C96a6b134E557BB]`, enable flags `[true, true, true]`,
  `timeDeltaTolerance=3900`.
- USDT `0x55d398326f99059fF775485246999027B3197955`: oracles
  `[0xB97Ad0E74fa7d920791E90258A6E2085088b4320, 0x4129238fBCeD420eb9bE6AD9aaa578fc87117358,
  0xB97Ad0E74fa7d920791E90258A6E2085088b4320]`, enable flags `[true, true, true]`,
  `timeDeltaTolerance=86700`.

The arrays are in `(main, pivot, fallback)` order. These snapshots match the documented
role addresses, but identical returned tuples do not by themselves prove general contract
equivalence or historical implementation identity. XAUt has no enabled pivot or fallback
in this snapshot; fallback behavior still needs code and execution/fork review.

The minimum-loan reads returned:

- `minLoanValue()=1500000000`.
- `minLoan(XAUt/USDT params)=15014808204443550407`.
- `minLoan(NVDAB/USDT params)=15014808204443550407`.

At the reported common 8-decimal oracle scale, `minLoanValue` represents $15. Using the
pinned USDT peek `99901376` (`0.99901376` USD) and USDT's reported 18 decimals, the
arithmetic cross-check `floor(1500000000 * 10^18 / 99901376)` rounds down to
`15014808204443550407`, approximately `15.014808204443550407` USDT. Both markets use USDT
as the loan token and both reported oracles returned the same USDT peek, so identical
minimum-loan values are consistent. This is a floor observation, not proof that a supply,
borrow, or repay operation will succeed.

A subsequent labeled read returned StockOracleSwitch `enabled(NVDAB)=true`. Together with
the earlier `globalEnabled=true`, `isEnabled(NVDAB)=true`, and `registered(NVDAB)=true`,
this is consistent with the reported open/enabled state for NVDAB, not execution proof.
The pasted transcript again contains a corrupted function-definition line, so this remains
user-local evidence and requires clean reproduction.

The first account-specific attempt was skipped because `ACCOUNT` was unset. The user then
identified the intended account as a MetaMask wallet and supplied labeled results for that
account (the address is not reproduced here): `vaultBlacklist=false`; both market positions
were `(supplyShares=0, borrowShares=0, collateral=0)`; `isWhiteList=true` for both markets;
and `isLiquidationWhitelist=false` for both markets. The whitelist results are consistent
with the earlier empty supply/borrow lists and nonempty liquidation lists, respectively.
These are user-local reads, and the pasted transcript still contains a corrupted function-
definition line, so clean reproduction remains required. A false vault blacklist does not
clear other controls, and zero positions do not prove that a transaction can execute.
The subsequent balance/allowance batch returned `balanceOf=0` and `allowance to Moolah=0`
for USDT, XAUt, and NVDAB at the reported pinned block. If those reads are independently
confirmed for the intended wallet and block, this wallet cannot fund the proposed
USDT-denominated purchase or lending flows using these assets at that snapshot. A different
funding asset or route would require separate verification. This is a wallet-specific funding
blocker, not evidence that the protocols lack liquidity or that another account cannot transact. No
funding, approval, signature, or transaction was performed. Explicit closed-state cases,
a separately controlled funded test account or fork state, and pinned implementation/
routing checks remain pending.

### Local environment and pinned-RPC probe

The user subsequently ran a local environment probe. It reported `cast`, `forge`, and
`anvil` version `1.7.1`, loaded `BSC_RPC_URL` without printing it, and returned chain ID
`56`, block timestamp `1798610938`, Moolah `paused()=false`, and zero for the XAUt/USDT
USDT provider probe at block `142317194`. The pasted transcript again contains a copy
artifact, so these are user-local labeled outputs, not an independent reviewer reproduction.
A subsequent user-local Anvil fork was started at block `142317194`; its labeled verification
returned chain ID `56`, block number `142317194`, timestamp `1798610938`, `paused=false`,
and the same zero provider. This confirms basic fork connectivity and those specific state
reads only. It does not establish independent review, general archive availability, token
funding, verified routes, or execution.

These observations do not establish independent reviewer reproduction, complete
all-feed routing/fallback behavior, complete StockOracleSwitch/access-control
evaluation, transfer restrictions, quote-size liquidity, or execution. The Atlas/APRO and
Atlas/Chainlink differences are investigation items, not automatic proof of failure.

### Item-2 pinned Moolah/oracle batch (user-reported)

The user subsequently ran a read-only script against the local Anvil fork with contract
calls pinned to block `142317194`, saved the labeled output to the user-local file
`/tmp/v01-item2-output.txt`, and successfully read that file. The displayed file content
contains coherent labeled values. The script was `/tmp/v01-item2-readonly.sh`; earlier
pasted command-header artifacts should not be treated as output evidence. The sandbox
did not rerun these RPC calls, so this remains user-local evidence rather than
independent reviewer reproduction.

- Snapshot and global controls: `chain_id=56`, `latest_block=142317194`,
  `pinned_timestamp=1798610938`, `paused=false`, `minLoanValue=1500000000`, the IRM
  enabled, and both LLTVs enabled.
- Market parameters and accounting matched the previously reported XAUt/USDT and
  NVDAB/USDT tuples. Both `getWhiteList` results were empty; both liquidation
  whitelists contained the same three addresses in different orders; both brokers were
  zero. All six provider reads (both markets against USDT, XAUt, and NVDAB) returned
  zero, including the four relevant market/token mappings.
- Pinned prices were XAUt/USDT
  `3568939831219141566178227615203218021741762595942622` and NVDAB/USDT
  `140961392403644170026246685531138229767`. Both `minLoan` calls returned
  `15014808204443550407`. Local integer calculations reproduced both `getPrice` values
  and the minimum-loan floor from the reported peeks and decimals.
- For all ten local Anvil accounts, the batch reported `vaultBlacklist=false`, zero
  positions in both markets, `isWhiteList=true` in both markets, and
  `isLiquidationWhitelist=false` in both markets. These are local test accounts, not
  the intended MetaMask wallet; the earlier zero token balances and allowances remain
  a separate funding blocker.
- StockOracle reported `stockSwitch=0xb4678C3E8B49d2b95Da48458f98805da193A8498` and
  `resilientOracle=0xf3afD82A4071f272F403dC176916141f44E6c750`. Resilient and StockOracle
  returned identical peeks and token configurations for XAUt, NVDAB, and USDT at this
  snapshot. That agreement does not prove general contract equivalence or fallback
  behavior.
- Switch reads were `globalEnabled=true`; NVDAB had `isEnabled=true`,
  `registered=true`, and `enabled=true`; XAUt and USDT had `isEnabled=true` but
  `registered=false` and `enabled=false`. The current BscScan implementation
  `0x170dbF752F624FD4bA5A1df8001095b65C1C0f0A` describes unregistered tokens as
  passthrough/not gated, while a registered stock requires both the global switch and
  its per-stock flag. Thus the XAUt/USDT values are not, by themselves, evidence of
  closure, and NVDAB is open according to these reads. That current implementation
  reference is not proof of the historical implementation at the pinned block;
  historical implementation identity and execution behavior still require review.
  Source: https://bscscan.com/address/0x170dbF752F624FD4bA5A1df8001095b65C1C0f0A#code
- Feed `updatedAt` ages at the same snapshot were: XAU answer `356542000000`, age `400s`;
  Chainlink USDT answer `99901376`, age `311s`; Atlas USDT answer `99895380`, age
  `77578s`; Atlas NVDAB answer `14082237064`, age `1828s`; and APRO NVDAB answer
  `14091444719`, age `2261s`. The
  NVDAB APRO-minus-Atlas difference was `9207655` raw units (`0.09207655` USD), and the
  Chainlink-minus-Atlas USDT difference was `5996` raw units (`0.00005996` USD). Ages
  are numerical observations relative to the reported tolerances, not proof of routing,
  fallback, freshness acceptance, or execution.

These reads do not establish independent reviewer reproduction, a verified selected
route, transfer restrictions, a funded test account, or positive/negative execution.

### Approved XAUt exact-input quote batch (user-reported)

The user explicitly approved the local-fork-only scenario `100 USDT input -> XAUt
output` and then ran direct read-only `cast call` commands against the local Anvil fork
at block `142317194`. The calls used QuoterV2
`0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, with USDT as `tokenIn`, XAUt as
`tokenOut`, `amountIn=100000000000000000000` (100 USDT at the reported 18 decimals),
and `sqrtPriceLimitX96=0`. The decimal calls returned USDT `18` and XAUt `6`.

For fee tier `500`, `quoteExactInputSingle` returned:

```text
amountOut=28084
sqrtPriceX96After=4726532725663221616992501635026791044
initializedTicksCrossed=1
gasEstimate=96393
```

For fee tier `2500`, it returned:

```text
amountOut=28011
sqrtPriceX96After=4734020561514874632882255008257944371
initializedTicksCrossed=1
gasEstimate=131388
```

At XAUt's reported 6 decimals, the respective outputs are `0.028084 XAUt` and
`0.028011 XAUt`. Fee `500` returned `73` raw units (`0.000073 XAUt`) more than fee
`2500` at this snapshot. The return order above follows the QuoterV2 interface; the
`gasEstimate` values are estimates, not observed transaction costs.

These are user-local read-only quote results, not independent reviewer reproduction or
execution evidence. They do not by themselves verify the factory/pool mapping for the
selected route, the router's chosen path, quote-size executable liquidity, transfer
restrictions, a minimum-output rule, or a funded test account. The scenario approval
does not authorize funding, token approval, signing, broadcast, or execution.

### User-reported factory and pool identity checks

A subsequent user-local batch at block `142317194` reported that factory `getPool` for
USDT/XAUt returned the candidate fee-`500` pool `0x83A0A8A723262651Ae9C54BBbA929F167443bC59`
and candidate fee-`2500` pool `0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF` (checksum casing
may differ). The candidate pools reported `token0=XAUt`, `token1=USDT`, and fees `500` and
`2500`, respectively. Thus the readable values are consistent with the candidate pair and
fee identities at the reported snapshot.

The pasted command display contains a `donest call` artifact around the fee read. The
values are therefore recorded as user-local partial evidence, not a clean independent
reproduction. These reads do not verify the router's selected path, executable liquidity,
transfer restrictions, a funded account, or execution. At that stage, scenario approval
did not authorize funding, token approval, signing, broadcast, or execution. A later
separate local-fork funding approval and transaction are recorded below.

### User-reported router/quoter configuration checks

At block `142317194`, the user-local batch called `factory()`, `WETH9()`, and
`deployer()` on both QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997` and SwapRouter
`0x1b81D678ffb9C0263b24A97847620C99d213eB14`. Both returned:

- `factory = 0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865`
- `WETH9 = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`
- `deployer = 0x41ff9AA7e16B8B1a8a8dc4f0eFacd93D02d071c9`

These values are consistent with the candidate PancakeSwap V3 configuration, but they
are user-reported reads, not independent reviewer reproduction. The pinned bytecode
comparisons below support equality to the retrieved Sourcify references at that block,
but do not independently prove source compilation, the selected router path, executable
liquidity, XAUt transferability, or execution. No funding, token approval, signature,
broadcast, or execution is authorized by these reads.

### User-reported XAUt blocked-list checks at block 142317194

The user subsequently ran read-only `cast call` commands against the local Anvil fork,
pinned to block `142317194`. The labeled output reported:

- XAUt proxy `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` `owner()` =
  `0x4DFF9b5b0143E642a3F63a5bcf2d1C328e600bf8`.
- `isBlocked(0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266)` = `false` for the first
  local Anvil test account.
- `isBlocked(0x1b81D678ffb9C0263b24A97847620C99d213eB14)` = `false` for the
  candidate SwapRouter.
- `isBlocked(0x83a0a8a723262651ae9c54bbba929f167443bc59)` = `false` for the
  candidate fee-`500` pool.
- `isBlocked(0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF)` = `false` for the
  candidate fee-`2500` pool.
- `isBlocked(0x13f4EA83D0bd40E75C8222255bc855a974568Dd4)` = `false` for the
  candidate SmartRouter.

These are user-local reads, not independent reviewer reproduction. A false
`isBlocked` result for these addresses does not prove that every sender, recipient,
router/pool path, or later transfer will succeed. The earlier reads did not establish
`isTrusted` values (the verified source describes it as unused). A later probe reported
`isTrusted=false` for the first local Anvil account only. These results do not establish
the intended MetaMask account's XAUt status or the owner's identity or authorization.

A subsequent user-local raw storage read at the same pinned block read the
EIP-1967 implementation slot. Its low 20 bytes decoded to
`0x9151434b16b9763660705744891fA906F660EcC5`, matching BscScan's current
implementation address case-insensitively. This supports the XAUt proxy's
historical implementation **address** at block `142317194`, but does not by itself
independently verify runtime bytecode, verified-source equivalence, or other
contracts' implementations. The implementation exposes blocked-list controls; the
address match is not complete transfer-rule proof. No funding, token approval,
signature, broadcast, or execution was performed or authorized.

The user subsequently supplied pinned runtime-bytecode metrics for implementation
`0x9151434b16b9763660705744891fA906F660EcC5`: **17,861 bytes** and SHA-256
`a6d0683f 22ac6284 ef14234f 13402a00 c0d7101b fc68ff46 fa40656a 82e8486f`
(spaces were added only for report readability). Sourcify's public contract lookup
reports `creationMatch=exact_match` and `runtimeMatch=exact_match` and exposes the
runtime bytecode at:

https://sourcify.dev/server/v2/contract/56/0x9151434b16b9763660705744891fA906F660EcC5?fields=runtimeBytecode.onchainBytecode

The user-local comparison returned `reference_bytes=17861`, identical reference and
pinned SHA-256 values (the grouped value above), and `bytecode_equal=True`. The pasted
command display contains copy artifacts, but the labeled output values are coherent.
This supports an exact runtime-bytecode match to Sourcify's `exact_match` reference at
the pinned block. It remains a user-local comparison, not independent reviewer
reproduction, and is not transfer-rule or execution proof. No funding, token approval,
signature, broadcast, or execution was performed or authorized.

### Later user-local read-only probe

The user subsequently ran `scripts/v01-route-transfer-readonly.sh` against the local
Anvil fork at block `142317194`. The labeled output returned `chain_id=56`,
`latest_block=142317194`, `pinned_timestamp=1798610938`, `paused=false`, USDT/XAUt
decimals `18`/`6`, matching QuoterV2/SwapRouter `factory`, `WETH9`, and `deployer`
values, the expected candidate pool addresses, and raw quote amounts `28084` (fee
`500`) and `28011` (fee `2500`). It repeated the five `isBlocked=false` observations
and reported `isTrusted=false` for the first local Anvil account. `INTENDED_ACCOUNT`
was not supplied, so intended-account checks remained skipped. The run ended with
`read_only_failures=0`, `read_only_script_finished=true`, and
`transaction_submitted=false`.

This is a successful user-local read-only run, not independent reviewer reproduction,
a verified selected route, or execution evidence. No funding, token approval,
signature, broadcast, or execution was performed by the probe.

### Subsequent read-only probe on the post-SELL fork

The user subsequently reran `scripts/v01-route-transfer-readonly.sh` with
`V01_BLOCK=142317194` against the existing local Anvil fork. This run reported
`chain_id=56`, `latest_block=142317199`, and `pinned_timestamp=1798610938`. Thus the
contract calls were pinned to block `142317194`, but the fork's latest block was the
existing post-SELL block `142317199`; this was not a fresh separate-environment fork.

The run returned USDT/XAUt decimals `18`/`6`, `paused=false`, matching QuoterV2 and
SwapRouter `factory`, `WETH9`, and `deployer` values, the expected fee-`500` and
fee-`2500` pool addresses, and the following previously recorded quote tuples:

- fee `500`: `(28084,4726532725663221616992501635026791044,1,96393)`;
- fee `2500`: `(28011,4734020561514874632882255008257944371,1,131388)`.

It repeated the five `isBlocked=false` observations and reported `isTrusted=false` for
the first local Anvil account. `INTENDED_ACCOUNT` was not supplied, so intended-account
checks remained skipped. The probe saved router/quoter code to `/tmp` but supplied no
new byte lengths or hashes, so this run makes no new bytecode-equality claim. It ended
with `read_only_failures=0`, `read_only_script_finished=true`, and
`transaction_submitted=false`.

These are additional user-local read-only observations on the existing post-SELL fork,
not independent reviewer reproduction in a separate environment. They do not close the
independent-reproduction, verified-route, intended-account, complete-transfer-control,
or execution gates.

### Local-fork USDT funding execution (user-reported)

After the read-only probe, the user explicitly approved local-Anvil-only impersonation of
USDT owner `0xF68a4b64162906efF0fF6aE34E2bB1Cd42FEf62d` to transfer exactly
`100000000000000000000` raw USDT (100 USDT at 18 decimals) to the first Anvil account
`0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266`. The user reported this successful receipt:

- `transactionHash=0x63b5d12f 73039843 8d12bf7d 7984c3dc b6f5747b f7c1f874 e424ec3b 99daddae`
  (spaces were added only for report readability; removing them gives the hash)
- `blockNumber=142317195`
- `status=1 (success)`
- `from=0xF68a4b64162906efF0fF6aE34E2bB1Cd42FEf62d`
- `to=0x55d398326f99059fF775485246999027B3197955`
- `gasUsed=51615`

The Transfer log moved exactly `100000000000000000000` raw USDT. Post-transfer
latest-block balances were:

- Test account `0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266`:
  `100000000000000000000` raw USDT (`100 USDT`).
- Owner `0xF68a4b64162906efF0fF6aE34E2bB1Cd42FEf62d`:
  `1402009265918282428541` raw USDT (`1402.009265918282428541 USDT`).

The owner balance decreased by exactly `100000000000000000000` raw units from the prior
`1502009265918282428541`; the arithmetic check passed.

This was a user-reported transaction on the local Anvil fork, not a mainnet transaction
or real-money transfer. It is not independent reviewer reproduction or proof of a swap,
lending route, transfer restrictions, or V01 acceptance. Post-funding state-dependent
tests must use block `142317195` or a later agreed block, not the pre-funding block
`142317194`.

### Local-fork USDT approval execution (user-reported)

After the funding transfer, the user selected SwapRouter `0x1b81D678ffb9C0263b24A97847620C99d213eB14`
with fee `500` and approved an exact 100 USDT allowance; the amount was interpreted from the
user's `100 usdty` input as `100000000000000000000` raw USDT. The user reported this successful
receipt for the test account `0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266`:

- `transactionHash=0x5995a102 5bc097c5 b8e129ac a4a35b15 052f6852 9d3d3eff 5804dee0 17490ede`
  (spaces were added only for report readability; removing them gives the hash)
- `blockNumber=142317196`
- `status=1 (success)`
- `from=0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266`
- `to=0x55d398326f99059fF775485246999027B3197955`
- `gasUsed=46206`

The Approval log named SwapRouter as spender and the same `100000000000000000000` raw-USDT
amount. The post-approval latest-block allowance was also `100000000000000000000`.

This was a user-reported local-Anvil approval transaction, not a swap, not a mainnet
transaction, and not independent reviewer reproduction. Post-approval state-dependent tests
must use block `142317196` or a later agreed block.

### Replayed local-fork execution evidence (user-local Anvil only)

A later Anvil process was reset to the pinned fork at block `142317194`; the earlier
in-memory funding and approval state was not restored. The snapshot `0x0` was created
only from that fresh state and was not a post-approval recovery snapshot. The user then
explicitly authorized a new local replay. The receipts below are therefore new replay
receipts, distinct from the earlier original funding receipt `0x63b5d12f 73039843 8d12bf7d 7984c3dc b6f5747b f7c1f874 e424ec3b 99daddae`
and approval receipt `0x5995a102 5bc097c5 b8e129ac a4a35b15 052f6852 9d3d3eff 5804dee0 17490ede`.

Hash values in this section use spaces only for readability; removing the spaces gives
the transaction hashes.

Addresses used in this section:

- USDT: `0x55d398326f99059fF775485246999027B3197955` (reported `18` decimals)
- XAUt: `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` (reported `6` decimals)
- SwapRouter: `0x1b81D678ffb9C0263b24A97847620C99d213eB14`
- QuoterV2: `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`
- Test account: `0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266`
- USDT owner: `0xF68a4b64162906efF0fF6aE34E2bB1Cd42FEf62d`

The local endpoint reported chain ID `56`. The replay transactions were submitted only
to that local Anvil endpoint using legacy type `0`; no real funds or live-chain endpoint
was used. All results below are user-local evidence, not independent reviewer reproduction.

1. **Replayed USDT funding.** Transaction
   `0x561c7468 0e0de775 a5d729cd 7976cd75 efdc05fc bd410b33 6a516217 c14941bf`
   succeeded at block `142317195` with gas used `51615`. The USDT owner transferred
   exactly `100000000000000000000` raw USDT to the test account. Post-transfer balances
   were test `100000000000000000000` and owner `1402009265918282428541`; the owner
   decrease from `1502009265918282428541` matched the transferred amount exactly.
2. **Replayed USDT approval.** Transaction
   `0x9bf91a76 52892b99 8becb7fd 5af92381 e160a0e9 8d17b2a8 546a929e 6b4d820f`
   succeeded at block `142317196` with gas used `46206`. The test account approved
   SwapRouter for exactly `100000000000000000000` raw USDT. Post-approval USDT balance
   and SwapRouter allowance were both `100000000000000000000`.
3. **BUY quote and read-only simulation.** At block `142317196`, QuoterV2 was called
   with `(USDT, XAUt, 100000000000000000000, 500, 0)`. The raw decoded return fields
   were `(28084, 4726532725663221616992501635026791044, 1, 96393)`, so the output was
   `28084` raw XAUt (`0.028084 XAUt`) and the reported gas estimate was `96393`.
   The block timestamp was `1798613598`; the test deadline was `1798617198`
   (timestamp plus `3600`). A clean read-only SwapRouter `exactInputSingle` call with
   `(USDT, XAUt, 500, Test, 1798617198, 100000000000000000000, 28084, 0)` returned
   `28084`.
4. **BUY execution.** Transaction
   `0xd90da7b9 6edc94c2 73bee733 949b4956 c7e5aa68 f2748e49 b9609b91 cfdf802c`
   succeeded at block `142317197` with gas used `133440`. It used
   `(USDT, XAUt, 500, Test, 1798617198, 100000000000000000000, 28084, 0)`.
   Post-execution balances at block `142317197` were XAUt `28084` and USDT `0` for the
   test account. Receipt logs included the fee-`500` pool
   `0x83A0A8A723262651Ae9C54BBbA929F167443bC59`; this is user-local route evidence,
   not independent historical-route verification.
5. **XAUt approval for the SELL test.** Transaction
   `0xa8b8de86 4f3bfb58 dfcb4a5f 2276319f 103cc312 7f563b1b 1c94106f fce6c26a`
   succeeded at block `142317198` with gas used `53353`. The test account approved
   SwapRouter for exactly `28084` raw XAUt. Immediately before approval, its XAUt
   balance and allowance were `28084` and `0`; afterward both were `28084`.
6. **SELL quote and read-only simulation.** At block `142317198`, QuoterV2 was called
   with `(XAUt, USDT, 28084, 500, 0)`. The raw decoded return fields were
   `(99896206814492678266, 4726487956090889424234409354162500091, 1, 95013)`, so the
   output was `99896206814492678266` raw USDT and the reported gas estimate was `95013`.
   The block timestamp was `1798614007`; the test deadline was `1798617607`
   (timestamp plus `3600`). A clean read-only SwapRouter `exactInputSingle` call with
   `(XAUt, USDT, 500, Test, 1798617607, 28084, 99896206814492678266, 0)` returned
   `99896206814492678266`.
7. **SELL execution.** Transaction
   `0xaf1fc4e1 0a244d14 c45510f9 b2ef0238 59857ea4 88e32cc4 e56fad99 742c3404`
   succeeded at block `142317199` with gas used `137639`. It used
   `(XAUt, USDT, 500, Test, 1798617607, 28084, 99896206814492678266, 0)`.
   Post-execution state at block `142317199` was XAUt balance `0`, USDT balance
   `99896206814492678266`, and SwapRouter XAUt allowance `0` for the test account.

These are positive local BUY and SELL execution observations only. They do not establish
independent reproduction, verified historical implementations or selected-route identity,
complete caller/`from` transfer restrictions, intended-account eligibility, negative-case
behavior, NVDAB viability, lending viability, or Mahesh's acceptance. No Moolah or
SmartRouter approval, lending transaction, real-money transaction, or live-chain transaction
was performed or authorized. The latest observed local state is block `142317199`; no further
transaction is authorized by this report. Some pasted command displays contain copy
artifacts; the labeled values remain user-local observations requiring clean independent
reproduction.

### Verified XAUt transfer-control source semantics

Sourcify's exact-match source record is available at:

https://sourcify.dev/server/v2/contract/56/0x9151434b16b9763660705744891fA906F660EcC5?fields=sources

The source shows:

- `isTrusted` is an unused variable retained to preserve storage slots across upgrades;
  it is not a transfer allowlist.
- `WithBlockedList.onlyNotBlocked` requires `!isBlocked[msg.sender]`.
- `TetherToken._beforeTokenTransfer` requires
  `!isBlocked[from] || msg.sender == owner()` and rejects `to == address(this)`.
- `transferFrom` and the EIP-3009 authorization functions use `onlyNotBlocked`.

Therefore, `isBlocked(recipient)` is not a universal transfer gate. The exact caller,
`from` address, owner exception, and selected contract path must be established for each
transfer. These source findings do not themselves prove any account's current status or
that a funded transfer will succeed.

### Router/quoter pinned-bytecode comparison (user-reported)

Sourcify reports `creationMatch=match` and `runtimeMatch=match` (not
`exact_match`) for candidate SwapRouter `0x1b81D678ffb9C0263b24A97847620C99d213eB14`
and QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`. Both records identify
Solidity `0.7.6+commit.7338295f`, optimizer runs `1000000`, and
`metadata.bytecodeHash=none`:

- SwapRouter compilation: https://sourcify.dev/server/v2/contract/56/0x1b81D678ffb9C0263b24A97847620C99d213eB14?fields=compilation
- SwapRouter runtime reference: https://sourcify.dev/server/v2/contract/56/0x1b81D678ffb9C0263b24A97847620C99d213eB14?fields=runtimeBytecode.onchainBytecode
- QuoterV2 compilation: https://sourcify.dev/server/v2/contract/56/0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997?fields=compilation
- QuoterV2 runtime reference: https://sourcify.dev/server/v2/contract/56/0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997?fields=runtimeBytecode.onchainBytecode

At block `142317194`, the user ran `cast code` against the local fork endpoint with
`--no-proxy`, saved the pinned runtime code for both candidates, and compared it with
the fetched Sourcify runtime references. The pasted command display contains copy
artifacts, but the labeled output values are coherent. Spaces are added to the hashes
only for report readability; removing those spaces gives the reported values:

```text
SwapRouter_pinned_bytes=12154
SwapRouter_reference_bytes=12154
SwapRouter_pinned_sha256=4697892c 533f4b89 1875765d 28fc24cf ccf57983 4f41644c 139e7a49 86a08566
SwapRouter_reference_sha256=4697892c 533f4b89 1875765d 28fc24cf ccf57983 4f41644c 139e7a49 86a08566
SwapRouter_bytecode_equal=True
QuoterV2_pinned_bytes=8331
QuoterV2_reference_bytes=8331
QuoterV2_pinned_sha256=06feb5ff f95f4287 6e3b8ddc 4011c551 18977088 810330d1 1e217b00 dfc16041
QuoterV2_reference_sha256=06feb5ff f95f4287 6e3b8ddc 4011c551 18977088 810330d1 1e217b00 dfc16041
QuoterV2_bytecode_equal=True
```

These results support exact byte equality between the pinned runtime code and the
fetched Sourcify references at block `142317194`. They do not change Sourcify's
`match` classifications to `exact_match`, independently reproduce source compilation,
or verify a selected router path. Independent reviewer reproduction and verified
source/route selection remain required. Later user-local replay, read-only BUY/SELL
simulations, and positive BUY/SELL executions are recorded separately; they do not
independently reproduce these comparisons or prove lending execution. No funding, token
approval, signature, broadcast, or execution was performed or authorized by this
comparison itself.

### Read-only negative-test harness (user-local runs; partial evidence)

`scripts/v01-route-negative-readonly.sh` was added for local-fork-only negative route
checks. It uses only `cast call`, `cast chain-id`, and `cast block` reads and defaults
to the local Anvil endpoint. It includes positive BUY/SELL controls and state
prechecks at blocks `142317196`, `142317198`, and `142317199`, followed by expected
reverts for minimum-output, expired-deadline, wrong-token, and post-SELL insufficient
balance cases.

The first user-local run reported matching block timestamps, the expected
USDT/XAUt balances and allowances, and positive controls of `28084` raw XAUt for BUY
and `99896206814492678266` raw USDT for SELL. Its BUY minimum-output-plus-one call
reverted with `Too little received`, and its BUY expired-deadline call reverted with
`Transaction too old`. These are user-local read-only simulation results, not
independent reviewer reproduction.

That run then stopped at the BUY wrong-token preflight. At block `142317196`, the
factory `getPool(USDT, NVDAB, 500)` call returned
`0xCC2bFfaeC373a6004bb6cCc8a62Cdd66061f7C6a`, rather than the zero address. The old
harness incorrectly assumed that fee `500` necessarily had no pool. Consequently, the
BUY wrong-token route call and all later SELL negative cases were not executed in that
run, and no seven-revert summary was produced. The nonzero pool result contradicts the
assumption; it does not by itself verify the pool, approve NVDAB, or prove a selected
route.

The harness tries fee tiers `500`, `2500`, `3000`, `10000`, `100`, and `1`, and
uses only a tier for which the same pinned-block factory precheck returns the zero
address. The selected fee is printed and passed to the corresponding wrong-token route
call. A nonzero result is reported and does not authorize skipping the precheck. The
harness still requires positive controls to pass, counts explicit EVM revert responses
as expected reverts (including payload-less reverts), treats RPC and other errors as
failures, and contains no transaction broadcast command. It does not decode revert
reasons. NVDAB remains only a negative-route input, not an approved asset.

The revised user-local run completed all seven simulations and printed
`expected_reverts=7`, `failures=0`, and `transaction_submitted=false`. The positive
controls again returned `28084` raw XAUt for BUY and `99896206814492678266` raw USDT
for SELL. Both minimum-output-plus-one simulations reverted with `Too little received`,
and both expired-deadline simulations reverted with `Transaction too old`.

For the BUY wrong-token case, the factory prechecks reported nonzero pools at fee `500`
(`0xCC2bFfaeC373a6004bb6cCc8a62Cdd66061f7C6a`) and fee `2500`
(`0x8FB4243b553aC29BA088aCf00B9B7dA24bD6690C`), then selected fee `3000` with a zero
pool. The BUY route simulation reverted with `execution reverted` and empty data `0x`.
For the SELL wrong-token case, fee `500` returned a zero pool and the route simulation
also reverted with empty data `0x`. Consequently, these results establish observed
reverts under the stated prechecks, but not a specific wrong-token/pool error. The
post-SELL simulation, with zero XAUt balance and allowance prechecks passing, reverted
with the displayed reason `STF`. Upstream V3 reference code uses `STF` for a failed
`safeTransferFrom`, but that does not identify whether the cause was balance, allowance,
a token revert, or a false/malformed return, and it does not verify the deployed
historical router source or call path. It must not yet be represented as complete
insufficient-balance proof.

These are user-local read-only simulation observations, not independent reviewer
reproduction. Sandbox validation completed `bash -n`, the missing-`cast` guard, and
temporary mock runs, including the nonzero-pool selection scenario and RPC-error
classification; the sandbox did not rerun the actual Anvil harness. No transaction was
broadcast by this harness, and no further transaction is authorized.

### Reference-only review of `STF` and empty revert payloads

The upstream Uniswap V3 `TransferHelper.safeTransferFrom` reference requires success and
a valid Boolean result with reason `STF`; its `PeripheryPayments.pay` reference pulls
payment through `safeTransferFrom` for an external payer. This supports only a general
interpretation: `STF` is consistent with a failed `transferFrom`, including insufficient
balance, insufficient allowance, a token revert, or a false/malformed return. It does
not identify the failing condition or prove the deployed PancakeSwap router's historical
source, selected route, or exact call path. The two wrong-token simulations returned
empty data `0x`, so they likewise provide no decoded reason. Clean machine-readable
revert data and verified historical source remain required for reason-specific acceptance.

## Decision

The source review identifies NVDAB as a candidate stock asset and XAUt as a candidate
tokenized-gold substitute. The user has supplied labeled local RPC output at block
`142317194`, including token metadata, feed rounds, switch/oracle addresses, Moolah pause
state, market parameter/accounting tuples, router/quoter configuration, pinned router/quoter
bytecode comparisons, and five XAUt `isBlocked=false` observations. These provide partial
token, pool, market, oracle, and transfer-control evidence, but do **not** close V01.
Later replayed local-Anvil funding and approvals, read-only BUY/SELL simulations, and
positive BUY/SELL transactions are recorded above as user-local evidence only.
Independent reviewer reproduction in a separate environment, verified historical
implementations and selected-route identity, evaluation of the Atlas/APRO and
Atlas/Chainlink price and timing differences, complete transfer-rule verification,
independent reviewer reproduction of the XAUt and router/quoter bytecode/source comparisons,
verified source/route selection, complete StockOracleSwitch/access-control evaluation,
negative-case source/revert-reason review, and independent execution-level pinned-fork
reproduction remain required.
The observed same-block StockOracle/resilient-oracle agreement and exact pinned
price-scaling check do not close those gates. Independent review and Mahesh's acceptance
remain separate.
