# service

Owner: Mahesh.

`src/fixture-api.ts` implements the shared HTTP contract with synthetic data.
`GET /orders/fixture-<state>` returns a sample order in each lifecycle state,
for example `/orders/fixture-refund-pending`.

Private routes need a signed request, as in the real service. Sign with a throwaway
key: see `tests/fixture-api.test.ts`.

`src/live-config.ts` and `src/redact.ts` are guards for the later service. Nothing
uses them yet except their tests.

The later service must ask `authorizeFunding` from `@zwa/shared` before **every**
response that shows a payment instruction, and must build LIVE order responses only
with `liveOrderResponse`. Never store an authorization, and never write `canFund` or
`funding` by hand. For a refund use `assertRefundable`, never the gate.

The fixture has no database, network client, wallet or signer. The production order
service is a later milestone and will not be built on top of it.
