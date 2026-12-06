import { useEffect, useRef, useState } from 'react';
import { useAppStore, type CaptainProfileInput } from '@/app/state';
import type { Captain } from '@/domain/types';
import { PHONE_ERROR, isValidPhone } from '@/domain/phone';
import { AccountCredentialsFields, credentialFieldErrors, credentialFieldOf } from '../AccountCredentialsFields';
import { CaptainPasswordReset } from './CaptainPasswordReset';
import { Button, Dialog, Field, FormRow, FormSection, Input, PhoneField, PHONE_HINT } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';

const EMPTY: CaptainProfileInput = { fullName: '', phone: '', username: '' };

/**
 * Edit an existing Captain (no vehicle data): name, phone and username only. The stored password
 * is never loaded into form state, and resetting it is the separate «إعادة تعيين كلمة المرور»
 * action (owner request 2026-12-02, D-A101). There is no create mode: new Captains register from
 * the app and become Captains only through Admin approval in «طلبات تسجيل الكباتن» (D-A103).
 */
export function CaptainFormDialog({ captain, onClose }: { captain: Captain | null; onClose: () => void }) {
  const updateCaptain = useAppStore((s) => s.updateCaptain);
  const [form, setForm] = useState<CaptainProfileInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [invalidAttempt, setInvalidAttempt] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  // After a failed submit, focus the first invalid field (inline errors explain each one).
  useEffect(() => {
    if (invalidAttempt) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalidAttempt]);
  const [submitting, setSubmitting] = useState(false);
  const set = (k: keyof CaptainProfileInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    // Never copy captain.password into form state.
    setForm(captain ? { fullName: captain.fullName, phone: captain.phone, username: captain.username } : EMPTY);
    setErrors({});
  }, [captain]);

  const submit = () => {
    if (!captain) return;
    const e: Record<string, string> = {};
    if (!form.fullName.trim()) e.fullName = 'الاسم الكامل مطلوب';
    if (!form.phone.trim()) e.phone = 'رقم الهاتف مطلوب';
    else if (!isValidPhone(form.phone)) e.phone = PHONE_ERROR;
    // The password is not edited here; a placeholder satisfies the shared credential check.
    const creds = credentialFieldErrors({ username: form.username, password: 'unchanged' });
    if (creds.username) e.username = creds.username;
    setErrors(e);
    if (Object.keys(e).length) return setInvalidAttempt((n) => n + 1);
    if (submitting) return;
    setSubmitting(true);
    const result = updateCaptain(captain.id, form);
    setSubmitting(false);
    const field = !result.ok ? credentialFieldOf(result.code) : null;
    if (!result.ok && field) {
      setErrors((er) => ({ ...er, [field]: result.error }));
      return setInvalidAttempt((n) => n + 1);
    }
    if (reportResult(result, 'تم حفظ بيانات الكابتن')) onClose();
  };

  return (
    <Dialog
      open={!!captain}
      onClose={onClose}
      title="تعديل بيانات الكابتن"
      footer={
        <>
          <Button variant="outline" className="flex-1 sm:flex-none" onClick={onClose}>إلغاء</Button>
          <Button className="flex-1 sm:flex-none" onClick={submit} loading={submitting}>حفظ</Button>
        </>
      }
    >
      <div ref={formRef} className="space-y-5">
        <FormSection title="بيانات الكابتن">
          <FormRow>
            <Field label="الاسم الكامل" required error={errors.fullName}>
              <Input value={form.fullName} onChange={(e) => set('fullName', e.target.value)} aria-invalid={!!errors.fullName} />
            </Field>
            <Field label="رقم الهاتف" required error={errors.phone} hint={PHONE_HINT}>
              <PhoneField value={form.phone} onChange={(v) => set('phone', v)} aria-invalid={!!errors.phone} />
            </Field>
          </FormRow>
        </FormSection>
        <AccountCredentialsFields
          idPrefix="captain"
          withPassword={false}
          username={form.username}
          password=""
          errors={{ username: errors.username }}
          onChange={(patch) => {
            if (patch.username !== undefined) set('username', patch.username);
            setErrors((er) => ({ ...er, username: '' }));
          }}
        />
        {captain && <CaptainPasswordReset captain={captain} />}
      </div>
    </Dialog>
  );
}
