import { useRef, useState } from 'react';
import type { MerchantOrderView, MerchantWriteFailure, MerchantWriteOutcome } from '@/application/merchantPortal';
import { CancelOrderFrame } from '@/features/orders/CancelOrderDialog';
import { CANCEL_OUTCOME_UNKNOWN, merchantWriteMessage } from './messages';

/** Failures after which the cancellation may already be applied: keep the key and retry it unchanged. */
const mayHaveBeenApplied = (f: MerchantWriteFailure) => f.kind === 'network' || f.kind === 'unavailable' || f.kind === 'unexpected';

/**
 * «إلغاء الطلب» on the live Merchant portal (Slice C2, D-A91) over `POST /merchant/orders/{ref}/cancel`.
 * The server decides under the order lock: it refuses once the Captain has arrived, and it ends the
 * assignment and withdraws an open offer itself. There is no reason field (the server stores none).
 *
 * One attempt (key) per order is kept while the outcome is unknown, so pressing «تأكيد الإلغاء» again
 * replays the same request; a definitive answer ends the attempt. Success closes and calls
 * `onCancelled` so the page re-reads its orders; a refusal stays open with the server's reason.
 */
export function LiveCancelOrderDialog({
  order,
  cancel,
  onClose,
  onCancelled,
}: {
  order: MerchantOrderView | null;
  cancel: (orderId: string, idempotencyKey: string) => Promise<MerchantWriteOutcome<MerchantOrderView>>;
  onClose: () => void;
  onCancelled: (order: MerchantOrderView) => void;
}) {
  const attempt = useRef<{ orderId: string; key: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!order || submitting) return; // no double submission
    const current = attempt.current?.orderId === order.orderId ? attempt.current : { orderId: order.orderId, key: crypto.randomUUID() };
    attempt.current = current;
    setSubmitting(true);
    setError(null);
    const out = await cancel(order.orderId, current.key);
    setSubmitting(false);
    if (out.ok) {
      attempt.current = null;
      onCancelled(out.value);
      onClose();
      return;
    }
    if (mayHaveBeenApplied(out.failure)) {
      setError(CANCEL_OUTCOME_UNKNOWN);
      return;
    }
    attempt.current = null;
    setError(merchantWriteMessage(out.failure));
  };

  return (
    <CancelOrderFrame reference={order?.orderNumber ?? null} submitting={submitting} onClose={close} onConfirm={() => void confirm()}>
      <div className="space-y-3 text-sm">
        <p className="text-ink-soft">يمكنك إلغاء الطلب قبل وصول الكابتن إلى المتجر فقط. لا يترتب على الإلغاء أي رسوم.</p>
        {error && <p role="alert" className="text-red-800">{error}</p>}
      </div>
    </CancelOrderFrame>
  );
}
