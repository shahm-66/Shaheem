import { useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView, ProfileDraft } from '@/application/adminMerchants';
import { ConfirmDialog } from '@/shared/components/ui';
import { writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/**
 * Confirms switching the branch's **commercial** status (new orders on/off) through the profile edit,
 * guarded by `expectedUpdatedAt` from the latest read. It never touches sign-in: login access is a
 * separate Identity command. A stopped branch keeps its records readable; re-enabling restores ordering
 * only when its pickup, coverage and prices allow it.
 */
export function CommercialStatusDialog({ merchant, onClose, onChanged }: { merchant: AdminMerchantView | null; onClose: () => void; onChanged: (m: AdminMerchantView) => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<ProfileDraft>();
  const [error, setError] = useState<string | null>(null);
  const active = merchant?.active ?? false;
  const close = () => { setError(null); attempt.reset(); onClose(); };

  const confirm = async () => {
    if (!merchant || !backend) return false;
    const draft: ProfileDraft = {
      storeName: merchant.storeName, categoryCode: merchant.categoryCode, phone: merchant.phone, active: !active, expectedUpdatedAt: merchant.updatedAt,
    };
    const out = await attempt.run(draft, (body, key) => backend.adminMerchants.updateProfile(merchant.merchantId, body, key));
    if (out.ok) {
      setError(null);
      onChanged(out.value);
      return true;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    if (out.failure.kind === 'stale') {
      const latest = await backend.adminMerchants.merchant(merchant.merchantId);
      if (latest.ok) onChanged(latest.value);
    }
    setError(writeFailureMessage(out.failure));
    return false;
  };

  return (
    <ConfirmDialog
      open={!!merchant}
      onClose={close}
      onConfirm={confirm}
      title={active ? `إيقاف طلبات ${merchant?.storeName ?? ''}؟` : `تفعيل طلبات ${merchant?.storeName ?? ''}؟`}
      description={active
        ? 'لن يتمكن الفرع من إنشاء طلبات جديدة. طلباته وسجلاته الحالية تبقى كما هي. تسجيل الدخول لا يتأثر.'
        : 'يعود الفرع لإنشاء الطلبات إذا كان لديه موقع استلام ومناطق مغطاة بأسعار مفعّلة. تسجيل الدخول لا يتأثر.'}
      confirmLabel={active ? 'إيقاف الطلبات' : 'تفعيل الطلبات'}
      variant={active ? 'danger' : 'secondary'}
    >
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </ConfirmDialog>
  );
}
