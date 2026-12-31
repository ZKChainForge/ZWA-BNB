# V01 market and execution feasibility

Date: 2026-12-30 UTC
Branch: `arena/ff3ae0a1-zwa-bnb`
Status: **BLOCKED / NO-GO for real trading and lending evidence**

## Why this is blocked

V01 requires an approved read-only BNB Chain RPC endpoint, a reproducible pinned block,
verified candidate assets and routes, and actual fork evidence. The user has now run
read-only mainnet calls in the separate local checkout and reported token, market, and
pool observations. Those observations are recorded in `v01-source-review.md`; they were
not independently rerun by the sandbox and are not acceptance evidence by themselves.

The requested priorities were recorded as tokenized gold, NVDAB subject to
verification, alternative tokenized stocks, and then other sufficiently liquid RWAs
with supported lending markets. NVDAB and XAUt remain candidates, not owner-approved
assets. No real trade, live-market transaction, or real-money claim has been made.
A later explicitly approved local-Anvil-only USDT owner impersonation, funding transfer,
and SwapRouter approval are recorded below; they are not an eligibility bypass or
swap/lending execution.

The latest instruction authorizes local implementation work without waiting for
separate intermediate report approvals, but it does not supply the missing pinned-fork,
route, oracle, transfer-rule, independent-review, or final-acceptance evidence.

## Feasibility matrix

| Required check | Result | Evidence / limitation |
|---|---|---|
| Read-only chain ID and pinned block | USER-LOCAL / PARTIAL | User-local calls at block `142317194` returned `chain_id=56` and timestamp `1798610938`. A later local probe reported Foundry `cast`/`forge`/`anvil` `1.7.1`. A user-local Anvil fork was subsequently started at block `142317194`; labeled verification returned matching chain ID, block number, timestamp, `paused=false`, and a zero provider. A later clean snapshot check also returned `chain_id=56`, `block_number=142317194`, and `timestamp=1798610938`. Basic fork verification is reported, but execution tests and independent reviewer reproduction remain |
| Local Anvil account/pool inventory | USER-LOCAL / HISTORICAL / PARTIAL | A user-reported batch pinned contract reads to block `142317194` and returned `chain_id=56`, `latest_block=142317194`, and `pinned_timestamp=1798610938`. At that earlier pre-funding snapshot, it reported ten local Anvil accounts, each with `10,000 BNB` but zero USDT, XAUt, and NVDAB balances and zero allowances to Moolah, the candidate SwapRouter, and the candidate SmartRouter. Factory `getPool` returned all three candidate pool addresses; factory/quoter/router and pool code was non-empty; pool `token0`/`token1`/`fee` matched the candidates; and all three pools reported `unlocked=true`. These are user-local reads with paste artifacts, not independent review, a router/quote check, or execution evidence. The accounts are local test accounts, not the intended MetaMask wallet. The first Anvil account was subsequently funded as recorded below; the intended MetaMask account remains unfunded. |
| Item-2 Moolah/oracle batch | USER-LOCAL / PARTIAL | The user-reported pinned batch was saved to and successfully read from the user-local `/tmp/v01-item2-output.txt`. It returned matching market parameters/accounting, empty supply/borrow whitelists, three-address liquidation whitelists, zero brokers/providers, `paused=false`, `minLoanValue=1500000000`, and both `minLoan=15014808204443550407`. Local arithmetic reproduced both `getPrice` values and the minimum-loan floor. Feed `updatedAt` ages were XAU `400`s, Chainlink USDT `311`s, Atlas USDT `77578`s, Atlas NVDAB `1828`s, and APRO NVDAB `2261`s; APRO/Atlas NVDAB difference was `0.09207655` USD and Chainlink/Atlas USDT difference was `0.00005996` USD. Switch reads were global enabled; NVDAB registered/enabled; XAUt/USDT unregistered with per-stock `enabled=false` but `isEnabled=true`. The current switch source says unregistered tokens pass through and registered stocks require global plus per-stock enablement. These are user-local reads, not independent reproduction, quote-size liquidity, transfer-rule proof, or execution evidence. |
| Tokenized gold purchase | QUOTE AND CONTRACT CONFIGURATION OBSERVED / EXECUTION NOT RUN / NO-GO | The user approved `100 USDT input -> XAUt output` on the local fork and reported pinned QuoterV2 exact-input quotes: fee `500` returned `28084` raw XAUt units (`0.028084 XAUt` at 6 decimals); fee `2500` returned `28011` (`0.028011 XAUt`). Fee `500` returned `0.000073 XAUt` more at this snapshot. Later user-local batches reported matching factory/getPool addresses, pool `token0=XAUt`, `token1=USDT`, fees `500`/`2500`, and matching QuoterV2/SwapRouter `factory`, `WETH9`, and `deployer` values. The pool batch display contains an artifact. Five pinned XAUt `isBlocked` reads returned `false` for the first local account, candidate SwapRouter, both candidate pools, and SmartRouter; this is partial evidence only. A subsequent user-local raw EIP-1967 storage read at the same block returned the current XAUt implementation address `0x9151434b16b9763660705744891fA906F660EcC5`, supporting the proxy implementation address. The user-local reference comparison returned `bytecode_equal=True` with matching 17,861-byte hashes; Sourcify source identifies `isTrusted` as unused and checks caller/`from` rather than treating recipient blocked status as a universal gate. Independent reviewer reproduction of the router/quoter bytecode comparisons, verified source/route selection, complete transfer-rule proof, swap simulation, minimum-output validation, or execution remain |
| Local-fork USDT approval | USER-LOCAL / EXECUTED / PARTIAL | The user selected SwapRouter `0x1b81D678ffb9C0263b24A97847620C99d213eB14` with fee `500` and executed a local-Anvil-only USDT approval for exactly 100 USDT at block `142317196` (`status=1`). The post-approval SwapRouter allowance is `100000000000000000000` raw units. The full receipt is recorded in `v01-source-review.md`. Swap simulation and swap execution remain; this was not a real-money transaction. |
| Local-fork USDT funding | USER-LOCAL / EXECUTED / PARTIAL | The user explicitly approved and executed a local-Anvil-only transfer of exactly 100 USDT from the reported USDT owner to the first Anvil account at block `142317195` (`status=1`). The test account received `100000000000000000000` raw USDT, and the owner balance decreased by the same amount. The full receipt is recorded in `v01-source-review.md`. This was not a real-money transaction; swap simulation, verified routing, swap/lending execution, independent review, and final acceptance remain. |
| Read-only route/transfer probe | USER-LOCAL / PASS / PARTIAL | The user ran `scripts/v01-route-transfer-readonly.sh` at block `142317194`; it returned the expected snapshot, token decimals, router/quoter configuration, pool addresses, and quotes, with `read_only_failures=0` and `transaction_submitted=false`. It repeated five `isBlocked=false` reads and reported `isTrusted=false` for the first local Anvil account. Intended-account checks were skipped because no public address was supplied. Independent reproduction, verified route selection, swap simulation, and execution remain. |
| Router/quoter pinned runtime bytecode | USER-LOCAL / PARTIAL | At block `142317194`, the user-local `cast code` comparison returned matching pinned/reference lengths and SHA-256 values with `bytecode_equal=True`: SwapRouter `12,154` bytes and QuoterV2 `8,331` bytes. Full hashes are recorded in `v01-source-review.md`. Sourcify classifies both records as `match`, not `exact_match`; independent reproduction, verified source/route selection, and execution remain. |
| NVDAB purchase | NOT RUN / NO-GO | Candidate token, market parameters, and factory/getPool-matched NVDAB/USDT pool observed; quote, fork, and transfer checks remain |
| Alternative tokenized stock purchase | NOT RUN / NO-GO | No owner-approved substitute or verified listing |
| Other liquid RWA purchase | NOT RUN / NO-GO | No verified asset/liquidity market supplied |
| Positive fork BUY and SELL | USER-LOCAL / FUNDED AND APPROVED / SWAP NOT RUN | The selected Anvil account received exactly 100 USDT at block `142317195` and approved exactly 100 USDT to SwapRouter fee `500` at block `142317196`. Swap simulation, verified historical implementations/routes, and positive/negative execution cases remain |
| Wrong token rejection | NOT RUN | Requires a verified route and fork test |
| Insufficient liquidity / min-output | NOT RUN | Pool liquidity snapshots are not quote-size or minimum-output evidence |
| Transfer restrictions and blocking roles | PARTIAL / NOT RUN | User-local pinned `isBlocked=false` reads for the first local Anvil account, candidate SwapRouter, both candidate pools, and SmartRouter; `owner()` also returned `0x4DFF9b5b0143E642a3F63a5bcf2d1C328e600bf8`. A user-local raw EIP-1967 read at the same block returned the current XAUt implementation address, and the user-local bytecode comparison matched Sourcify's `exact_match` reference. The later probe also reported `isTrusted=false` for the first local Anvil account. Verified source makes `isTrusted` unused and checks caller/`from` (with an owner exception) plus `to != address(this)`; it does not make recipient blocked status a universal gate. Intended-account status, route-specific caller/`from` analysis, independent reproduction, issuer/owner authorization, and execution remain unverified |
| Pool/market bytecode and decimals | PARTIAL | The user's pinned-block batch returned NVDAB/XAUt/USDT symbols and decimals `18`/`6`/`18`, plus market parameters and accounting; earlier pool pair/fee/liquidity/factory/`slot0` observations remain user-local. The XAUt proxy implementation-slot read matched the current implementation address; pinned runtime-bytecode metrics and a Sourcify `exact_match` reference are recorded in the source review, and the user-local comparison returned `bytecode_equal=True`. Independent reviewer reproduction, other implementation identities, and quote checks remain |
| Oracle price availability and scaling | PARTIAL | At block `142317194`, both pinned Moolah `getPrice` values exactly match the documented formula with user-reported token decimals and peek values; the new local batch also returned feed rounds, but independent reproduction and routing/freshness review remain |
| Oracle routing and feed freshness | PARTIAL / NOT RUN | User-local pinned rounds: Atlas NVDAB age `1828`s, APRO NVDAB age `2261`s with answer difference `0.09207655` USD; Atlas USDT age `77578`s and answer difference `0.00005996` USD versus Chainlink USDT age `311`s; XAU age `400`s and raw answer matches the XAUt peek. Ages are numerically within the reported tolerances, but routing/fallback semantics, price differences, complete closed-state evaluation, and independent reproduction remain |
| Lista collateral/borrow pair | PARTIAL / NO-GO | The user's pinned-block batch returned XAUt/USDT LLTV `770000000000000000` through Resilient and NVDAB/USDT LLTV `750000000000000000` through StockOracle, both with the reported IRM; NVDAB stored supply/borrow fields are zero; no access/fork verification |
| Provider and minimum-loan controls | PARTIAL | User-local pinned reads returned zero for the four relevant market/token provider mappings; the item-2 batch also returned zero for two additional cross-token provider reads. `minLoanValue=1500000000`; both `minLoan` calls returned `15014808204443550407` raw USDT units, consistent with the reported USDT price and 18 decimals after rounding down. Zero providers remove the documented exclusive provider gates, not other controls; a funded test account or fork state and fork verification remain |
| Intended account controls | PARTIAL / FUNDING BLOCKED | The user identified the intended account as a MetaMask wallet and reported `vaultBlacklist=false`, zero positions in both markets, `isWhiteList=true` for both, and `isLiquidationWhitelist=false` for both. The subsequent batch reported zero USDT, XAUt, and NVDAB balances and zero Moolah allowances for all three. If confirmed, this wallet cannot fund the proposed USDT-denominated flows using these assets at that snapshot; a different funding asset or route needs separate verification. It is also not eligible for direct liquidation. This is account-specific, not a protocol-wide liquidity conclusion; transfer rules and fork tests remain |
| Supply/withdraw and borrow viability | NOT RUN | Requires execution-equivalent pinned-fork tests and market controls |
| Market maturity and term-end behavior | NOT RUN | Requires verified market terms and fork tests |
| Oracle, liquidation, caps, and market-open limits | PARTIAL / NOT RUN | User-reported pinned reads: switch `globalEnabled=true`; NVDAB `isEnabled/registered/enabled=true`; XAUt and USDT `isEnabled=true` but `registered/enabled=false`. The current switch source says unregistered tokens pass through and registered stocks require global plus per-stock enablement, so the XAUt/USDT values are not alone a closure blocker. Both supply/borrow whitelists are empty (open gate per Lista docs); liquidation whitelists contain three addresses each; brokers and all six reported provider reads are zero; IRM and both LLTVs are enabled; Moolah `paused=false`. Six token-config calls returned matching Resilient/StockOracle tuples; XAUt has no enabled pivot/fallback in the snapshot. All ten local Anvil accounts reported `vaultBlacklist=false`, zero positions, `isWhiteList=true`, and `isLiquidationWhitelist=false` in both markets; the intended MetaMask account separately reported the same controls plus zero token balances/allowances. Explicit closed-state cases, a funded test account or fork state, caps/maturity, routing/fallback, historical implementation identity, and fork tests remain |

No synthetic result is presented as V01 acceptance.

## Commands and limitations

The sandbox's read-only public-RPC probe failed with `tls handshake eof`; no chain data
was returned and the endpoint is intentionally not recorded here. In the separate local
checkout, the user subsequently reported successful read-only calls for chain ID/block
number, token metadata/code size, Lista market parameters and accounting, three pool
candidates with factory/`slot0` observations, oracle `peek`/Moolah `getPrice` observations,
and oracle token configurations. The user then supplied a labeled pinned-block batch at
`142317194` with token metadata, all five feed rounds, StockSwitch/resilient addresses,
Moolah `paused=false`, and both market parameter/accounting tuples. A subsequent labeled
batch returned the switch states, empty supply/borrow whitelists, three-address
liquidation whitelists, zero brokers, and IRM/LLTV enablement flags. The latest labeled
batch returned zero for all four provider mappings, matching Resilient/StockOracle token
configurations for XAUt/NVDAB/USDT, `minLoanValue=1500000000`, and the same raw minimum
loan for both markets. A subsequent labeled read returned raw `enabled(NVDAB)=true`. After
the account was set, the user identified it as a MetaMask wallet and reported
`vaultBlacklist=false`, zero positions in both markets, `isWhiteList=true` for both, and
`isLiquidationWhitelist=false` for both. The subsequent batch reported zero USDT, XAUt, and
NVDAB balances and zero Moolah allowances for all three. The pasted transcripts still
contain corrupted function-definition lines, so their labeled values remain user-local and
require clean reproduction. The raw observations, local arithmetic, and official Lista
semantics are in `v01-source-review.md`; the sandbox did not rerun them. A later local
environment probe reported `cast`, `forge`, and `anvil` version `1.7.1` and reproduced the
chain ID, pinned block timestamp, `paused=false`, and zero provider values for the specific
probe calls. A user-local Anvil fork was subsequently started and basic verification
returned matching chain/block/timestamp and state probes. The latest user-local Anvil
inventory then reported the local test-account balances/allowances and pool factory/
`slot0`/liquidity observations described in `v01-source-review.md`; the fee-`500` pool
values differ from earlier observations and their block context must be established
before comparison. The later user-reported batch explicitly pinned its contract calls
to block `142317194` and directly confirmed all three pools' `token0`, `token1`, and
`fee` values, but its pasted command display still contains artifacts and it was not
independently rerun. The subsequent item-2 batch supplied pinned Moolah market/control,
oracle configuration/peek, switch, feed-round, and local-account control outputs; local
arithmetic reproduced the reported price and minimum-loan calculations. Its pasted
command header also contains artifacts, and it was not independently rerun. The item-2
output was subsequently saved to and successfully read from the user-local
`/tmp/v01-item2-output.txt`; this makes the labeled output available for review but does
not independently reproduce the RPC calls. The user subsequently supplied the approved
100 USDT to XAUt single-pool QuoterV2 results recorded above. Later user-local pinned
calls also reported matching router/quoter configuration and five XAUt
`isBlocked=false` results for the first local Anvil account, candidate SwapRouter, both
candidate pools, and SmartRouter. A subsequent user-local raw EIP-1967 storage read at the same block
returned the current XAUt implementation address, supporting the proxy implementation
address. The user also supplied the pinned implementation's 17,861-byte runtime-code
length and SHA-256; the user-local comparison against Sourcify's `exact_match` reference
returned `bytecode_equal=True`. The subsequent user-local pinned comparison reported
SwapRouter `12154` bytes and QuoterV2 `8331` bytes, with matching reference lengths and
SHA-256 values and `bytecode_equal=True` for both. Sourcify source identifies `isTrusted`
as unused and checks caller/`from` (with an owner exception) plus `to != address(this)`,
so recipient blocked status is not a universal gate. No independent reviewer reproduction,
verified selected route, complete transfer-rule review, or swap/lending execution test
occurred. The separate local-fork USDT funding transaction is recorded above and is not
swap/lending execution. The router/quoter comparisons remain user-local and do not
independently verify source compilation or route selection. This does not establish
general archive availability or execution.

The following remain **NOT RUN**: independent reviewer reproduction in a separate
environment, execution-level pinned-fork tests, selected-router and executable-liquidity checks, complete transfer-restriction checks, independent reviewer reproduction of the XAUt and router/quoter bytecode/source comparisons, and verified source/route selection,
evaluation of the Atlas/APRO and Atlas/Chainlink price/timing differences and routing
fallback behavior, complete StockOracleSwitch/access-control evaluation, a separately
controlled funded test account or fork state and execution checks, independent routing
verification, Lista access-control checks,
positive and negative fork lifecycles, real purchases/sales, lending, borrowing,
repayment, and authenticated credit-history integration.

## Required inputs to continue

The user has stated that they do not possess XAUt or NVDAB. This does not block
read-only RPC review, but it blocks positive purchase/sale/lending execution unless the
user approves an owner-approved substitute or a verified local-fork-only test-funding
method. The user subsequently selected Option B: prepare local-fork-only test work. The
user then explicitly approved the scenario `100 USDT input -> XAUt output` on the local
Anvil fork. The user subsequently confirmed approval for the seven-step work plan,
limited to a local Anvil fork. This later approval covers local-fork preparation and
execution work only; it does not authorize real funds or live-network transactions and
does not replace the independent reviewer reproduction and Mahesh's acceptance required
by steps 1 and 7. The local-fork USDT funding method was subsequently selected and
executed as recorded above. The selected SwapRouter allowance was subsequently approved;
swap simulation and swap/lending execution remain not run. Any separate Moolah or
SmartRouter approval requires separate verification. A real-money route must not be
inferred or used implicitly. The feasibility review can be finalized as
BLOCKED / NO-GO without claiming V01 acceptance; completing positive execution evidence
requires the missing assets/funding and the other gates below.

The reusable read-only probe `scripts/v01-route-transfer-readonly.sh` has been added; it
has not been executed in the sandbox because Foundry and a running fork are unavailable.
The user subsequently ran it successfully against their local fork; its output is
summarized above. The user then explicitly approved and executed the local-fork-only
100 USDT owner transfer recorded in `v01-source-review.md`. Post-funding state-dependent
checks must use block `142317195` or a later agreed block. The selected SwapRouter approval
was subsequently executed at block `142317196`; subsequent swap simulation must use that
block or a later agreed block.

1. Independent reviewer reproduction and execution-level pinned-fork tests at block
   `142317194` (or a newly agreed pinned block). A user-local Anvil fork has been
   started and basic verification is reported; the selected Anvil account has since been
   funded and approved for SwapRouter, while swap simulation, verified routes, execution
   cases, and independent review remain.
2. Official issuer documentation and independently reproduced token addresses and
   decimals for each candidate (USDT `18` is a user-reported observation, not independent
   verification).
3. The scenario is now approved as `100 USDT input -> XAUt output` on the local fork,
   and user-local single-pool quotes, factory/pool identities, router/quoter configuration,
   five partial XAUt blocked-list reads, the XAUt proxy implementation-slot read, pinned
   runtime-bytecode metrics, and user-local `bytecode_equal=True` Sourcify comparisons
   for XAUt, SwapRouter, and QuoterV2 have been supplied. The remaining requirements are
   independent reproduction of the PancakeSwap factory/pool addresses and `slot0` state,
   independent reviewer reproduction of the XAUt and router/quoter bytecode/source
   comparisons, verified source/route selection, executable quote-size liquidity, fees,
   minimum-output rules, and route-specific caller/`from` transfer restrictions for that
   exact trade.
4. Independent reviewer reproduction of the new pinned token/feed/market/control/provider/
   minimum-loan outputs, plus evaluation of the Atlas/APRO and Atlas/Chainlink differences
   and routing/fallback semantics; independent reproduction of the intended-account controls
   and balances/allowances, a separately controlled funded test account or fork state for
   execution, explicit StockOracleSwitch closed-state cases, independent review of the
   router/quoter bytecode/source comparisons and other implementation identities, caps,
   maturity, and term-end behavior.
5. An owner-approved substitute if NVDAB cannot be verified.
6. Independent review and Mahesh's acceptance before any later integration or funded
   operation.

Until those inputs and the required independent review exist, the honest result is
NO-GO for real trading/lending evidence, not a claim that the external protocols lack
support. Feasible local registry work remains separately reported in
`docs/protocol/handoff/v02-REPORT.md`.
