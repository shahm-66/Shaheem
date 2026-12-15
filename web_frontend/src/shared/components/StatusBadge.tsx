import type { OrderStatus } from '@/domain/types';
import { orderStatusLabel, orderStatusTone, type StatusAudience } from '@/domain/orderStatus';
import { FRESHNESS_LABEL, type LocationFreshness } from '@/domain/location';
import { Badge } from './ui';

/** `scheduled` swaps in the scheduled-order wording while it waits for Admin coordination. */
export function OrderStatusBadge({ status, scheduled, audience = 'admin' }: { status: OrderStatus; scheduled?: boolean; audience?: StatusAudience }) {
  return (
    <Badge tone={orderStatusTone(status, audience)} dot>
      {orderStatusLabel(status, { scheduled, audience })}
    </Badge>
  );
}

const FRESHNESS_TONE = { live: 'success', reported: 'success', stale: 'warning', last_known: 'neutral', demo: 'sand', none: 'neutral' } as const;

export function FreshnessBadge({ freshness }: { freshness: LocationFreshness }) {
  return <Badge tone={FRESHNESS_TONE[freshness]}>{FRESHNESS_LABEL[freshness]}</Badge>;
}

/** A Captain's derived operational status, as shown on badges and map markers. */
export type CaptainOpStatus = 'inactive' | 'offline' | 'busy' | 'available';

/**
 * The Arabic label of each operational status. Defined here, with the badge that shows it, so shared
 * presentation code never loads the demo store (`@/shared/hooks/application` re-exports it for demo screens).
 */
export const OP_STATUS_LABEL: Record<CaptainOpStatus, string> = {
  available: 'متاح',
  busy: 'في توصيل',
  offline: 'غير متاح',
  inactive: 'موقوف',
};

const OP_TONE = { available: 'success', busy: 'primary', offline: 'neutral', inactive: 'danger' } as const;

export function CaptainStatusBadge({ status }: { status: CaptainOpStatus }) {
  return (
    <Badge tone={OP_TONE[status]} dot>
      {OP_STATUS_LABEL[status]}
    </Badge>
  );
}
