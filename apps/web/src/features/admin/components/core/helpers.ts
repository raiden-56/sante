import { istDateInput } from '../../utils/format';

/** URL filter keys forwarded to GET /admin/orders. */
export const ORDER_FILTER_KEYS = ['q', 'status', 'sourceType', 'paymentStatus', 'paymentType', 'zoneId', 'shopId', 'warehouseId', 'customerId', 'riderId', 'from', 'to'];

export type RefundDecision = 'APPROVED' | 'REJECTED' | 'PROCESSED';

/** Decisions allowed from a refund's current status (mirrors the API's REFUND_TRANSITIONS). */
export const nextRefundStatuses = (s: string): RefundDecision[] =>
  s === 'REQUESTED' ? ['APPROVED', 'PROCESSED', 'REJECTED'] : s === 'APPROVED' ? ['PROCESSED', 'REJECTED'] : [];

/** Default settlement period: the last full Monday→Monday week in IST, as YYYY-MM-DD (end exclusive). */
export function lastWeekPeriod(now = new Date()): { start: string; end: string } {
  const today = istDateInput(now);
  const d = new Date(`${today}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thisMonday = new Date(d.getTime() - dow * 86_400_000);
  const prevMonday = new Date(thisMonday.getTime() - 7 * 86_400_000);
  return { start: prevMonday.toISOString().slice(0, 10), end: thisMonday.toISOString().slice(0, 10) };
}

/** IST midnight of a YYYY-MM-DD as an ISO instant. */
export const istMidnight = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
