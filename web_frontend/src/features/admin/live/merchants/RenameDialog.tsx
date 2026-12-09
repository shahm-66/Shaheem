import { useEffect, useState } from 'react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { isValidUsername, USERNAME_INVALID } from '@/domain/account';
import { Button, Dialog, Field, Input } from '@/shared/components/ui';
import { fieldMessage, USERNAME_UNAVAILABLE, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/**
 * «تغيير اسم المستخدم» (`PUT /admin/merchants/{id}/username`, 2026-12-08). The account id and user number
 * stay the same and the old name stays reserved, so no other account can take it. The password and
 * sessions are not touched. Where the server does not offer the route (Merchant provisioning off) the
 * dialog says so.
 */
export function RenameDialog({ merchant, onClose, onRenamed }: { merchant: AdminMerchantView | null; onClose: () => void; onRenamed: (m: AdminMerchantView) => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<{ username: string }>();
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const resetAttempt = attempt.reset;
  useEffect(() => { setUsername(merchant?.username ?? ''); setError(null); resetAttempt(); }, [merchant?.merchantId, merchant?.username, resetAttempt]);
  const close = () => { if (!saving) onClose(); };

  const submit = async () => {
    if (!merchant || !backend || saving) return;
    const value = username.trim();
    if (!value) return setError(fieldMessage('username_required') ?? null);
    if (!isValidUsername(value)) return setError(USERNAME_INVALID);
    setSaving(true);
    setError(null);
    const out = await attempt.run({ username: value }, (b, key) => backend.adminMerchants.rename(merchant.merchantId, b.username, key));
    setSaving(false);
    if (out.ok) return onRenamed(out.value);
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    setError(
      f.kind === 'username_unavailable' ? USERNAME_UNAVAILABLE
        : f.kind === 'invalid' ? fieldMessage(f.fields.username) ?? writeFailureMessage(f)
          : f.kind === 'not_found' ? 'تغيير اسم المستخدم غير متاح في هذه البيئة، أو لم يعد التاجر موجوداً.'
            : writeFailureMessage(f),
    );
  };

  return (
    <Dialog
      open={!!merchant}
      onClose={close}
      size="sm"
      title="تغيير اسم المستخدم"
      footer={<><Button variant="outline" onClick={close} disabled={saving}>إلغاء</Button><Button onClick={() => void submit()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'حفظ'}</Button></>}
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-soft">يبقى الاسم الحالي محجوزاً لهذا الحساب، ولا تتغير كلمة المرور. يدخل التاجر بالاسم الجديد.</p>
        <Field label="اسم المستخدم الجديد" required htmlFor="rename-merchant" error={error ?? undefined}>
          <Input id="rename-merchant" value={username} dir="ltr" autoComplete="off" spellCheck={false} className="rtl:text-right" disabled={!!attempt.unresolved()} onChange={(e) => setUsername(e.target.value)} aria-invalid={!!error} />
        </Field>
      </div>
    </Dialog>
  );
}
