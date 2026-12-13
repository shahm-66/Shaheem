import type { OrderOrigin } from '@/application/adminMerchants';
import { Badge } from '@/shared/components/ui';

/** Admin label of an order SHAHM's team created on a branch's behalf (R7, D-A116): «طلب خارجي». Nothing for portal orders. */
export function ExternalOrderBadge({ origin }: { origin: OrderOrigin }) {
  return origin === 'admin_external' ? <Badge tone="info">طلب خارجي</Badge> : null;
}
