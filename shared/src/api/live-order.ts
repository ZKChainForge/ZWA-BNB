/**
 * How a LIVE service builds an order response. The payment instruction, the order
 * address of an unfunded order and `canFund` come from the funding gate and from
 * nowhere else, so a service cannot show them by filling in fields.
 */
import type { Hex } from '../encoding.ts';
import { consumeFundingAuthorization } from '../funding-gate.ts';
import type { FundingAuthorization } from '../funding-gate.ts';
import { orderResponseSchema } from './schemas.ts';
import type { OrderResponse, OrderView } from './schemas.ts';

export type LiveOrderRecord = Omit<OrderView, 'funding' | 'predictedOrderAddress'> & {
  /** Address recomputed when funding was authorized. Null if it never was. */
  orderAddress: Hex | null;
};

/**
 * `authorization` is null whenever the gate refused, and for every order that is
 * past payment. Recovery needs no authorization: the refund and the address that
 * holds the money are shown from the record.
 */
export function liveOrderResponse(
  record: LiveOrderRecord,
  authorization: FundingAuthorization | null,
  canExecute: boolean,
  now: bigint,
): OrderResponse {
  const { orderAddress, ...rest } = record;
  const allowed =
    authorization === null
      ? null
      : consumeFundingAuthorization(authorization, record.orderCommitment, now);
  const unfunded = record.state === 'AWAITING_ELIGIBILITY' || record.state === 'AWAITING_PAYMENT';
  return orderResponseSchema.parse({
    mode: 'LIVE',
    canFund: allowed !== null,
    canExecute,
    data: {
      ...rest,
      predictedOrderAddress: allowed?.destination ?? (unfunded ? null : orderAddress),
      funding: allowed?.instruction ?? null,
    },
  });
}
