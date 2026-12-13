import { useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminCaptainRowView } from '@/application/adminCaptains';
import { ConfirmDialog } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import { captainWriteMessage } from './messages';

/**
 * Confirms suspending or reactivating the Captain's account (`POST /admin/accounts/{userId}/status`).
 * The server ends the sessions of a suspended account and refuses a suspension during an active
 * delivery. The Captain's reported availability is a separate fact and is not changed by either.
 */
export function LiveCaptainStatusDialog({ captain, onClose, onChanged }: {
  captain: AdminCaptainRowView | null;
  onClose: () => void;
  onChanged: (captainId: string, active: boolean, replayed: boolean) => void;
}) {
  const backend = useBackend();
  const attempt = useWriteAttempt<{ active: boolean }>();
  const [error, setError] = useState<string | null>(null);
  const suspend = captain?.active ?? false;
  const close = () => { setError(null); attempt.reset(); onClose(); };

  const confirm = async () => {
    if (!captain || !backend) return false;
    setError(null);
    const out = await attempt.run({ active: !suspend }, (body, key) => backend.adminCaptains.setAccountActive(captain.userId, body.active, key));
    if (out.ok) {
      toast.success(out.value.active ? 'تم تفعيل حساب الكابتن' : 'تم إيقاف حساب الكابتن',
        out.value.active ? undefined : { description: `انتهت ${out.value.revokedSessions} جلسة نشطة.` });
      onChanged(captain.userId, out.value.active, out.replayed);
      return true;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    setError(captainWriteMessage(out.failure));
    return false;
  };

  return (
    <ConfirmDialog
      open={!!captain}
      onClose={close}
      onConfirm={confirm}
      title={suspend ? 'إيقاف حساب الكابتن؟' : 'تفعيل حساب الكابتن؟'}
      confirmLabel={suspend ? 'إيقاف الحساب' : 'تفعيل الحساب'}
      variant={suspend ? 'danger' : 'secondary'}
    >
      {captain && (
        <div className="space-y-3 text-sm text-ink-soft">
          <p className="rounded-xl bg-cream px-3 py-2 text-ink"><b>{captain.fullName}</b> · <bdi dir="ltr">{captain.username}</bdi></p>
          <p>{suspend
            ? 'تنتهي جلساته فوراً، ولا يستطيع الدخول أو استلام طلبات جديدة حتى يُفعَّل الحساب. إذا كان لديه توصيل نشط يُرفض الإيقاف ولا يتغير الطلب. السجلات والرصيد لا تتغير.'
            : 'يستطيع الدخول مجدداً بكلمة مروره الحالية. التفعيل لا يغيّر التوفر الذي حدّده الكابتن بنفسه.'}</p>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-800">{error}</p>}
        </div>
      )}
    </ConfirmDialog>
  );
}
