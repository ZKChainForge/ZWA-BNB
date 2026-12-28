# service

Owner: Mahesh.

`src/fixture-api.ts` implements the shared HTTP contract with synthetic data.
`GET /orders/fixture-<state>` returns a sample order in each lifecycle state,
for example `/orders/fixture-refund-pending`.

Private routes need a signed request, as in the real service. Sign with a throwaway
key: see `tests/fixture-api.test.ts`.

`src/live-config.ts` and `src/redact.ts` are guards for the later service. Nothing
uses them yet except their tests.

The fixture has no database, network client, wallet or signer. The production order
service is a later milestone and will not be built on top of it.
