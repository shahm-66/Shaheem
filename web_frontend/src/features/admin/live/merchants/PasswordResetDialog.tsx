import { useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminWrite } from '@/application/adminMerchants';
import { newPasswordError, PASSWORD_HINT, passwordPolicyMessage } from '@/domain/account';
import { Button, Dialog, Field, PasswordField } from '@/shared/components/ui';
import { writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/**
 * «إعادة تعيين كلمة المرور» (R1 `POST /admin/accounts/{userId}/password-reset`): a separate, write-only
 * action. The Admin types the new password; it is sent once, never shown again, never stored, and the
 * field is cleared on any definitive answer, cancel and close. The server revokes the account's sessions.
 * Merchant and Captain accounts share it: `account` is the exact target and `who` names its owner.
 */
export function PasswordResetDialog({ account, who, reset, onClose }: {
  account: { userId: string; username: string; name: string } | null;
  who: 'التاجر' | 'الكابتن';
  reset: (userId: string, password: string, key: string) => Promise<AdminWrite<{ revokedSessions: number }>>;
  onClose: () => void;
}) {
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
    if (!account || !backend || saving) return;
    // An attempt whose outcome is unknown is resent unchanged before anything new is checked.
    const pending = attempt.unresolved();
    const invalid = pending ? undefined : newPasswordError(password, account.username);
    if (invalid) return setError(invalid);
    const body = pending ?? { password };
    setSaving(true);
    setError(null);
    const out = await attempt.run(body, (b, key) => reset(account.userId, b.password, key));
    setSaving(false);
    if (attempt.unresolved() === null) setPassword('');
    if (out.ok) {
      setDone(`تم تعيين كلمة المرور الجديدة. انتهت ${out.value.revokedSessions} جلسة نشطة لهذا الحساب.`);
      return;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    setError(out.failure.kind === 'password_policy' ? passwordPolicyMessage(out.failure.codes) : writeFailureMessage(out.failure));
  };

  return (
    <Dialog
      open={!!account}
      onClose={close}
      size="sm"
      title="إعادة تعيين كلمة المرور"
      description={account ? <>{account.name} · <bdi dir="ltr">{account.username}</bdi></> : undefined}
      footer={done
        ? <Button onClick={close}>تم</Button>
        : <><Button variant="outline" onClick={close} disabled={saving}>إلغاء</Button><Button variant="danger" onClick={() => void submit()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'تعيين كلمة المرور'}</Button></>}
    >
      {done ? (
        <p role="status" className="rounded-xl bg-secondary-50 px-3 py-2 text-sm text-secondary">{done}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">كلمة المرور الحالية لا تُعرض أبداً. بعد التعيين تنتهي جلسات هذا الحساب، ويدخل {who} بكلمة المرور الجديدة.</p>
          <Field label="كلمة المرور الجديدة" required htmlFor="reset-account-password" error={error ?? undefined} hint={PASSWORD_HINT}>
            <PasswordField id="reset-account-password" value={password} disabled={!!attempt.unresolved()} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-invalid={!!error} aria-describedby="reset-account-password-msg" />
          </Field>
        </div>
      )}
    </Dialog>
  );
}
