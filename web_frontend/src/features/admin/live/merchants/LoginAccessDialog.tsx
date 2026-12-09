import { useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { ConfirmDialog } from '@/shared/components/ui';
import { writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/**
 * Confirms enabling or disabling the branch account's **sign-in** (`POST /admin/accounts/{userId}/status`).
 * Disabling revokes its sessions on the server. It never changes the commercial status or any order.
 * The user id comes from the branch detail the Admin opened.
 */
export function LoginAccessDialog({ merchant, onClose, onChanged }: { merchant: AdminMerchantView | null; onClose: () => void; onChanged: () => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<{ active: boolean }>();
  const [error, setError] = useState<string | null>(null);
  const allowed = merchant?.loginActive ?? false;
  const close = () => { setError(null); attempt.reset(); onClose(); };

  const confirm = async () => {
    if (!merchant || !backend) return false;
    const out = await attempt.run({ active: !allowed }, (body, key) => backend.adminMerchants.setLoginActive(merchant.userId, body.active, key));
    if (out.ok) {
      setError(null);
      onChanged();
      return true;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    setError(writeFailureMessage(out.failure));
    return false;
  };

  return (
    <ConfirmDialog
      open={!!merchant}
      onClose={close}
      onConfirm={confirm}
      title={allowed ? `إيقاف دخول ${merchant?.storeName ?? ''}؟` : `السماح بدخول ${merchant?.storeName ?? ''}؟`}
      description={allowed
        ? 'لن يتمكن هذا الحساب من تسجيل الدخول، وتنتهي جلساته الحالية فوراً. حالة الطلبات والسجلات لا تتغير.'
        : 'سيتمكن هذا الحساب من تسجيل الدخول مجدداً بكلمة مروره الحالية. حالة الطلبات لا تتغير.'}
      confirmLabel={allowed ? 'إيقاف الدخول' : 'السماح بالدخول'}
      variant={allowed ? 'danger' : 'secondary'}
    >
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </ConfirmDialog>
  );
}
