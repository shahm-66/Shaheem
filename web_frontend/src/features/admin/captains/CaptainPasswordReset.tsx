import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { Captain } from '@/domain/types';
import { DEMO_PASSWORD_NOTE, newPasswordError, PASSWORD_HINT } from '@/domain/account';
import { Button, Field, FormSection, PasswordField } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';

/**
 * «إعادة تعيين كلمة المرور» inside the Captain edit dialog — deliberately separate from saving the
 * profile (owner request 2026-12-02). The field starts empty; leaving it untouched changes nothing.
 * The current password is never loaded or shown. The existing `resetAccountPassword` use case sets
 * the new value and audits the event without the password. Prototype only: real credentials belong
 * to ASP.NET Identity on the server.
 */
export function CaptainPasswordReset({ captain }: { captain: Captain }) {
  const resetAccountPassword = useAppStore((s) => s.resetAccountPassword);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = () => {
    if (saving) return;
    const invalid = newPasswordError(password, captain.username);
    if (invalid) return setError(invalid);
    setSaving(true);
    const ok = reportResult(resetAccountPassword({ role: 'captain', id: captain.id }, password), 'تم تعيين كلمة مرور جديدة للكابتن');
    setSaving(false);
    if (ok) { setPassword(''); setError(null); setOpen(false); }
  };

  return (
    <FormSection title="كلمة المرور">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">لا تُعرض كلمة المرور الحالية. حفظ البيانات لا يغيّرها.</p>
          <Button size="sm" variant="outline" icon={<KeyRound className="h-4 w-4" />} onClick={() => setOpen(true)}>إعادة تعيين كلمة المرور</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Field label="كلمة المرور الجديدة" htmlFor="captain-new-password" error={error} hint={`${PASSWORD_HINT} تُطبَّق فوراً عند الضغط على «تعيين»، بشكل منفصل عن حفظ البيانات. ${DEMO_PASSWORD_NOTE}`}>
            <PasswordField id="captain-new-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} autoComplete="new-password" aria-invalid={!!error} aria-describedby="captain-new-password-msg" />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={apply} loading={saving}>تعيين كلمة المرور</Button>
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setPassword(''); setError(null); }}>إلغاء</Button>
          </div>
        </div>
      )}
    </FormSection>
  );
}
