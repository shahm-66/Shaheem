import { useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { isServerUsername, MAX_CAPTAIN_NAME_LENGTH, type AdminCaptainDetailView, type CaptainProfileDraft } from '@/application/adminCaptains';
import { isValidPhone, PHONE_ERROR } from '@/domain/phone';
import { Button, Dialog, Field, FormRow, FormSection, Input, PhoneField, PHONE_HINT } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { fieldMessage, USERNAME_UNAVAILABLE } from '../merchants/messages';
import { PasswordResetDialog } from '../merchants/PasswordResetDialog';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import { CaptainDetailGate } from './CaptainDetailGate';
import { captainWriteMessage } from './messages';

type Errors = Partial<Record<'fullName' | 'phone' | 'username', string>>;
type Saved = (next: AdminCaptainDetailView, replayed: boolean) => void;

/**
 * «تعديل بيانات الكابتن» (`PATCH /admin/captains/{id}`, D-A101): name, phone and username. The old
 * username stays reserved for this account. Resetting the password is a separate action with its own
 * dialog, and saving the profile never touches it.
 */
export function LiveCaptainEditDialog({ captainId, onClose, onSaved }: { captainId: string | null; onClose: () => void; onSaved: Saved }) {
  // Closing is refused while a save or the password dialog is busy, so no answer is lost by a stray Escape.
  const busy = useRef(false);
  const close = () => { if (!busy.current) onClose(); };
  return (
    <Dialog open={!!captainId} onClose={close} title="تعديل بيانات الكابتن">
      {captainId && (
        <CaptainDetailGate key={captainId} captainId={captainId}>
          {(captain) => <EditForm captain={captain} busy={busy} onClose={close} onSaved={onSaved} />}
        </CaptainDetailGate>
      )}
    </Dialog>
  );
}

function EditForm({ captain, busy, onClose, onSaved }: { captain: AdminCaptainDetailView; busy: { current: boolean }; onClose: () => void; onSaved: Saved }) {
  const backend = useBackend()!;
  const attempt = useWriteAttempt<CaptainProfileDraft>();
  const [form, setForm] = useState<CaptainProfileDraft>({ fullName: captain.fullName, username: captain.username, phone: captain.phone });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<CaptainProfileDraft>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, undefined])) }));
  };
  const locked = saving || attempt.unresolved() !== null;
  const refuse = (next: Errors) => {
    setErrors(next);
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const submit = async () => {
    if (saving) return;
    const pending = attempt.unresolved();
    const draft = pending ?? { fullName: form.fullName.trim(), username: form.username.trim(), phone: form.phone };
    if (!pending) {
      const e: Errors = {};
      if (!draft.fullName) e.fullName = fieldMessage('full_name_required');
      else if (draft.fullName.length > MAX_CAPTAIN_NAME_LENGTH) e.fullName = fieldMessage('full_name_too_long');
      if (!isValidPhone(draft.phone)) e.phone = PHONE_ERROR;
      if (!draft.username) e.username = fieldMessage('username_required');
      else if (!isServerUsername(draft.username)) e.username = fieldMessage(/^[A-Za-z0-9_.]+$/.test(draft.username) ? 'username_length' : 'username_characters');
      if (Object.keys(e).length) return refuse(e);
    }
    busy.current = true;
    setSaving(true);
    setFailure(null);
    const out = await attempt.run(draft, (body, key) => backend.adminCaptains.updateProfile(captain.userId, body, key));
    busy.current = false;
    setSaving(false);
    if (out.ok) {
      toast.success('تم حفظ بيانات الكابتن');
      onSaved(out.value, out.replayed);
      return onClose();
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    if (f.kind === 'username_unavailable') return refuse({ username: USERNAME_UNAVAILABLE });
    if (f.kind === 'invalid') refuse({ fullName: fieldMessage(f.fields.fullName), phone: fieldMessage(f.fields.phoneNumber), username: fieldMessage(f.fields.username) });
    setFailure(captainWriteMessage(f));
  };

  return (
    <div ref={formRef} className="space-y-5">
      <p className="text-sm text-ink-soft">الحساب: <b>{captain.fullName}</b> · <bdi dir="ltr">{captain.username}</bdi></p>
      <FormSection title="بيانات الكابتن">
        <FormRow>
          <Field label="الاسم الكامل" required error={errors.fullName}>
            <Input value={form.fullName} disabled={locked} onChange={(e) => set({ fullName: e.target.value })} aria-invalid={!!errors.fullName} />
          </Field>
          <Field label="رقم الهاتف" required error={errors.phone} hint={PHONE_HINT}>
            <PhoneField value={form.phone} disabled={locked} onChange={(phone) => set({ phone })} aria-invalid={!!errors.phone} />
          </Field>
        </FormRow>
        <Field label="اسم المستخدم" required error={errors.username} hint="4 إلى 30 حرفاً إنجليزياً أو رقماً أو «_» أو «.». يبقى الاسم السابق محجوزاً لهذا الحساب.">
          <Input value={form.username} disabled={locked} dir="ltr" autoComplete="off" spellCheck={false} className="rtl:text-right" onChange={(e) => set({ username: e.target.value })} aria-invalid={!!errors.username} />
        </Field>
      </FormSection>
      <FormSection title="كلمة المرور">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">لا تُعرض كلمة المرور الحالية. حفظ البيانات لا يغيّرها.</p>
          <Button size="sm" variant="outline" icon={<KeyRound className="h-4 w-4" />} disabled={locked} onClick={() => { busy.current = true; setResetting(true); }}>إعادة تعيين كلمة المرور</Button>
        </div>
      </FormSection>
      {failure && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t border-cream-dark pt-3">
        <Button variant="outline" onClick={onClose} disabled={saving}>إلغاء</Button>
        <Button onClick={() => void submit()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'حفظ'}</Button>
      </div>
      <PasswordResetDialog
        account={resetting ? { userId: captain.userId, username: captain.username, name: captain.fullName } : null}
        who="الكابتن"
        reset={backend.adminCaptains.resetPassword}
        // Released after this event, so the Escape that closes the password dialog does not also close this one.
        onClose={() => { setResetting(false); setTimeout(() => { busy.current = false; }); }}
      />
    </div>
  );
}
