import { useRef, useState } from 'react';
import type { ServiceArea } from '@/domain/types';
import { Button, Dialog } from '@/shared/components/ui';

/**
 * Confirms activating / deactivating an area and explains the impact, presentation only. The counts come from the
 * container: the demo counts its store, the live page shows the server's counts. `onConfirm(active)` returns true
 * when saved, which closes the dialog; the container shows the toast.
 */
export function ZoneStatusDialogView({
  zone,
  merchantsUsing,
  sections,
  orderCount,
  onConfirm,
  onClose,
  pending = false,
}: {
  zone: ServiceArea | null;
  merchantsUsing: number;
  sections: number;
  orderCount: number;
  onConfirm: (active: boolean) => boolean | Promise<boolean>;
  onClose: () => void;
  pending?: boolean;
}) {
  const active = zone?.status === 'active';
  // Each zone shown (or the dialog closing) is a new session; a late answer closes only its own (Codex review).
  const [shown, setShown] = useState<string | null>(zone?.id ?? null);
  const [session, setSession] = useState(0);
  const currentSession = useRef(session);
  currentSession.current = session;
  if ((zone?.id ?? null) !== shown) {
    setShown(zone?.id ?? null);
    setSession((n) => n + 1);
  }

  return (
    <Dialog
      open={!!zone}
      onClose={onClose}
      size="sm"
      title={active ? `إيقاف منطقة ${zone?.name}؟` : `تفعيل منطقة ${zone?.name}؟`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>تراجع</Button>
          <Button
            variant={active ? 'danger' : 'secondary'}
            loading={pending}
            onClick={() => {
              if (!zone || pending) return;
              const mine = session;
              const out = onConfirm(!active);
              // The demo store answers at once and closes in the same click; an API save closes when confirmed.
              if (typeof out === 'boolean') {
                if (out) onClose();
              } else void out.then((saved) => saved && currentSession.current === mine && onClose());
            }}
          >
            {active ? 'إيقاف المنطقة' : 'تفعيل'}
          </Button>
        </>
      }
    >
      {active ? (
        <div className="space-y-2 text-sm text-ink-soft">
          <p>أثر الإيقاف:</p>
          <ul className="list-disc space-y-1 ps-5">
            <li>لن تُقبل طلبات جديدة لعملاء داخلها لدى <b>{merchantsUsing}</b> تاجر.</li>
            {sections > 0 && <li>تفرعاتها (<b>{sections}</b>) تتوقف معها ولا تُقبل طلبات إليها.</li>}
            <li>الطلبات السابقة (<b>{orderCount}</b>) تبقى كما هي برسومها المحفوظة.</li>
            <li>أسعار التجار لهذه المنطقة تبقى محفوظة وتعود عند إعادة التفعيل.</li>
          </ul>
        </div>
      ) : (
        <p className="text-sm text-ink-soft">ستعود المنطقة متاحة للتجار المفعّلة لديهم بأسعارهم المحفوظة.</p>
      )}
    </Dialog>
  );
}
