import { useState } from 'react';
import { useAppStore } from '@/app/state';
import type { DeliveryOrder, ID } from '@/domain/types';
import { Field, Textarea } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';
import { CancelOrderFrame } from './CancelOrderFrame';

/**
 * Cancellation with confirmation, for Admin (default) or for the Merchant that owns the order
 * (`merchantId`). The store enforces the approved rights (owner 2026-12-02): the Merchant only
 * before the Captain's first arrival at the shop; Admin at any stage except a delivered order.
 * Cancelling never moves money (there is no hold and nothing is debited before delivery).
 */
export function CancelOrderDialog({ order, merchantId, onClose }: { order: DeliveryOrder | null; merchantId?: ID; onClose: () => void }) {
  const cancelOrder = useAppStore((s) => s.cancelOrder);
  const merchantCancelOrder = useAppStore((s) => s.merchantCancelOrder);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const asMerchant = merchantId !== undefined;

  const close = () => {
    setReason('');
    onClose();
  };
  const confirm = () => {
    if (!order || submitting) return; // no double submission
    setSubmitting(true);
    const result = asMerchant ? merchantCancelOrder(merchantId, order.id, reason) : cancelOrder(order.id, reason);
    const ok = reportResult(result, `تم إلغاء الطلب ${order.reference}`);
    setSubmitting(false);
    if (ok) close();
  };

  return (
    <CancelOrderFrame reference={order?.reference ?? null} submitting={submitting} onClose={close} onConfirm={confirm}>
      <div className="space-y-3">
        <Field label="سبب الإلغاء" optional>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={asMerchant ? 'مثال: ألغى العميل الطلب' : 'مثال: طلب التاجر الإلغاء هاتفياً'} />
        </Field>
        <p className="text-xs text-ink-muted">
          {asMerchant
            ? 'يمكنك إلغاء الطلب قبل وصول الكابتن إلى المتجر فقط. لا يترتب على الإلغاء أي رسوم.'
            : 'الإلغاء متاح للإدارة في كل مراحل الطلب عدا الطلب المُسلَّم. لا يترتب عليه خصم أو غرامة تلقائية.'}
        </p>
      </div>
    </CancelOrderFrame>
  );
}
