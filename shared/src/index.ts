/**
 * Shared protocol interfaces, owned by Mahesh. Group A (trading) and Group B
 * (credit) are accepted separately; see shared/interface-groups.json.
 */
// Common
export * from './errors.ts';
export * from './encoding.ts';
export * from './signature.ts';
// Group A: trading
export * from './order.ts';
export * from './create2.ts';
export * from './proof-inputs.ts';
export * from './fees.ts';
export * from './order-policy.ts';
export * from './order-state.ts';
export * from './root-registry.ts';
export * from './proof-submission.ts';
export * from './funding-request.ts';
export * from './funding-gate.ts';
export * from './authorization.ts';
// Group B: credit, provisional
export * from './credit/policy.ts';
export * from './credit/loan.ts';
export * from './credit/encrypted-inputs.ts';
export * from './credit/snapshot.ts';
export * from './credit/eligibility.ts';
// HTTP API, uses both groups
export * from './api/schemas.ts';
export * from './api/live-order.ts';
