# service

Owner: Mahesh.

`src/fixture-api.ts` implements the shared HTTP contract with synthetic data.
`GET /orders/fixture-<state>` returns a sample order in each lifecycle state,
for example `/orders/fixture-refund-pending`.

It has no database, network client, wallet or signer. The production order
service is a later milestone and will not be built on top of it.
