# credit

Owner: Akshay. Empty until A01 decides the Zama host network and SDK version.

Use a self-contained toolchain in this directory with its own lockfile. Read
`docs/M00-TEAM-HANDOFF.md` first: the npm `latest` release of `@fhevm/solidity`
has no BNB Chain configuration.

`tests/reference/credit-oracle.ts` is a plaintext oracle for checking results.
It is not FHE and must not be imported from here except by tests.
