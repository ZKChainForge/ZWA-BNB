# contracts

Owner: Vikram, except `test/conformance/`, which is Mahesh's and read-only here.

- `src/`: order factory, trading, refund, registry and lending contracts (V02 on)
- `test/`: contract tests; mock verifiers belong here and nowhere else
- `script/`: unsigned local templates only

Import shared code as `@zwa/shared/OrderV1.sol`. Compiler settings live in the
root `foundry.toml`. Changing them changes the init-code hash, and therefore
every predicted order address.
