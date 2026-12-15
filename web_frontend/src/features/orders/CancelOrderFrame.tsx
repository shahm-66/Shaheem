// The cancellation confirmation frame, kept apart from the demo `CancelOrderDialog` so the live Merchant
// dialog can use it without loading the demo store (architecture review fix, 2026-12-14).
import type { ReactNode } from 'react';
import { Button, Dialog } from '@/shared/components/ui';

/**
 * The shared confirmation frame of every cancellation: «إلغاء الطلب …؟», «تراجع» and «تأكيد الإلغاء»
 * (danger). Used by the demo `CancelOrderDialog` and by the live Merchant dialog (Slice C2), so both read the
 * same. Open while `reference` is set; the confirm button shows `submitting`.
 */
export function CancelOrderFrame({
  reference,
  submitting,
  onClose,
  onConfirm,
  children,
}: {
  reference: string | null;
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={reference !== null}
      onClose={onClose}
      size="sm"
      title={reference !== null ? `إلغاء الطلب ${reference}؟` : ''}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            تراجع
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={submitting}>
            تأكيد الإلغاء
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
