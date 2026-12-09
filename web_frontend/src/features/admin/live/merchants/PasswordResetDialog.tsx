import { useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { Button, Dialog, Field, PasswordField } from '@/shared/components/ui';
import { fieldMessage, passwordPolicyMessage, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/**
 * «إعادة تعيين كلمة المرور» (R1 `POST /admin/accounts/{userId}/password-reset`): a separate, write-only
 * action. The Admin types the new password; it is sent once, never shown again, never stored, and the
 * field is cleared on success, cancel and close. The server revokes the account's sessions.
 */
export function PasswordResetDialog({ merchant, onClose }: { merchant: AdminMerchantView | null; onClose: () => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<{ password: string }>();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const close = () => {
    if (saving) return;
    setPassword('');
    setError(null);
    setDone(null);
    attempt.reset();
    onClose();
  };

  const submit = async () => {
    if (!merchant || !backend || saving) return;
    const body = attempt.unresolved() ?? (password ? { password } : null);
    if (!body) return setError(fieldMessage('password_required') ?? null);
    setSaving(true);
    setError(null);
    const out = await attempt.run(body, (b, key) => backend.adminMerchants.resetPassword(merchant.userId, b.password, key));
    setSaving(false);
    if (out.ok) {
      setPassword('');
      setDone(`تم تعيين كلمة المرور الجديدة. انتهت ${out.value.revokedSessions} جلسة نشطة لهذا الحساب.`);
      return;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    setError(out.failure.kind === 'password_policy' ? passwordPolicyMessage(out.failure.codes) : writeFailureMessage(out.failure));
  };

  return (
    <Dialog
      open={!!merchant}
      onClose={close}
      size="sm"
      title="إعادة تعيين كلمة المرور"
      description={merchant ? `حساب ${merchant.username}` : undefined}
      footer={done
        ? <Button onClick={close}>تم</Button>
        : <><Button variant="outline" onClick={close} disabled={saving}>إلغاء</Button><Button variant="danger" onClick={() => void submit()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'تعيين كلمة المرور'}</Button></>}
    >
      {done ? (
        <p role="status" className="rounded-xl bg-secondary-50 px-3 py-2 text-sm text-secondary">{done}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">كلمة المرور الحالية لا تُعرض أبداً. بعد التعيين تنتهي جلسات هذا الحساب، ويدخل التاجر بكلمة المرور الجديدة.</p>
          <Field label="كلمة المرور الجديدة" required htmlFor="reset-merchant-password" error={error ?? undefined}>
            <PasswordField id="reset-merchant-password" value={password} disabled={!!attempt.unresolved()} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-invalid={!!error} />
          </Field>
        </div>
      )}
    </Dialog>
  );
}
