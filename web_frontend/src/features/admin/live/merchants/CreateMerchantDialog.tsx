import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView, CreateMerchantDraft } from '@/application/adminMerchants';
import { isValidUsername, newPasswordError, PASSWORD_HINT, passwordPolicyMessage, USERNAME_INVALID } from '@/domain/account';
import { isValidPhone, normalizePhone, PHONE_ERROR } from '@/domain/phone';
import { Button, Dialog, Field, FormRow, FormSection, Input, PasswordField, PhoneField, PHONE_HINT } from '@/shared/components/ui';
import { LiveCategorySelect } from './LiveCategorySelect';
import { isUsablePoint, LivePickupFields, type LivePickupValue } from './LivePickupFields';
import { fieldMessage, OUTCOME_UNKNOWN, USERNAME_UNAVAILABLE, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

interface Form {
  storeName: string;
  categoryCode: string | null;
  phone: string;
  username: string;
  password: string;
  location: LivePickupValue;
}
type Errors = Partial<Record<'storeName' | 'categoryCode' | 'phone' | 'username' | 'password' | 'areaId' | 'pickup', string>>;

const EMPTY: Form = { storeName: '', categoryCode: null, phone: '', username: '', password: '', location: { governorateId: null, areaId: null, pickup: null, pickupSource: null } };

/** Server field keys → form fields. */
const SERVER_FIELD: Record<string, keyof Errors> = {
  storeName: 'storeName', categoryCode: 'categoryCode', phoneNumber: 'phone', username: 'username', password: 'password', 'pickup.areaId': 'areaId', pickup: 'pickup', 'pickup.source': 'pickup',
};

/**
 * «إضافة تاجر» on the real API (`POST /admin/merchants`, 2026-12-08): business details, category,
 * phone, Governorate → Area → map point, and the branch's sign-in username and password. The server
 * creates the account, role, username reservation, branch, pickup and audit in one transaction.
 *
 * A lost answer keeps the attempt (key + exact body): the form locks and «إعادة المحاولة» sends the
 * same request, so the server returns the branch it already created instead of making a second one.
 * The password lives only in this form's state and that attempt. Both drop it on any definitive answer
 * (created or refused), cancel and close; it is never stored or logged.
 */
export function CreateMerchantDialog({ open, onClose, onCreated }: { open: boolean; onClose: (maybeCreated: boolean) => void; onCreated: (merchant: AdminMerchantView) => void }) {
  const backend = useBackend();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const attempt = useWriteAttempt<CreateMerchantDraft>();
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus();
  }, [focusTick]);

  const clear = () => {
    setForm(EMPTY);
    setErrors({});
    setMessage(null);
    setUnknown(false);
    attempt.reset();
  };

  const close = () => {
    if (submitting) return;
    const maybeCreated = unknown;
    clear();
    onClose(maybeCreated);
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const validate = (): CreateMerchantDraft | null => {
    const e: Errors = {};
    if (!form.storeName.trim()) e.storeName = fieldMessage('store_name_required');
    if (!form.categoryCode) e.categoryCode = fieldMessage('category_required');
    if (!form.phone.trim()) e.phone = 'رقم الهاتف مطلوب';
    else if (!isValidPhone(form.phone)) e.phone = PHONE_ERROR;
    if (!form.location.areaId) e.areaId = fieldMessage('area_required');
    // A new branch's point always comes from the picker, which reports its source; without one nothing is sent.
    if (!isUsablePoint(form.location.pickup) || !form.location.pickupSource) e.pickup = fieldMessage('coordinates_required');
    if (!form.username.trim()) e.username = fieldMessage('username_required');
    else if (!isValidUsername(form.username)) e.username = USERNAME_INVALID;
    const passwordError = newPasswordError(form.password, form.username);
    if (passwordError) e.password = passwordError;
    setErrors(e);
    if (Object.keys(e).length) {
      setFocusTick((n) => n + 1);
      return null;
    }
    const point = form.location.pickup!;
    return {
      storeName: form.storeName.trim(), categoryCode: form.categoryCode!, phone: normalizePhone(form.phone), username: form.username.trim(),
      password: form.password, pickup: { areaId: form.location.areaId!, lat: point.lat, lng: point.lng, source: form.location.pickupSource! },
    };
  };

  const submit = async () => {
    if (submitting || !backend) return;
    // An attempt whose outcome is unknown is always resent unchanged before anything new.
    const draft = attempt.unresolved() ?? validate();
    if (!draft) return;
    setSubmitting(true);
    setMessage(null);
    const out = await attempt.run(draft, (body, key) => backend.adminMerchants.create(body, key));
    setSubmitting(false);
    if (out.ok) {
      clear();
      onCreated(out.value);
      return;
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    const stillUnknown = attempt.unresolved() !== null;
    setUnknown(stillUnknown);
    if (!stillUnknown) set('password', '');
    if (f.kind === 'invalid') {
      const next: Errors = {};
      for (const [field, code] of Object.entries(f.fields)) if (SERVER_FIELD[field]) next[SERVER_FIELD[field]] = fieldMessage(code);
      setErrors(next);
      setFocusTick((n) => n + 1);
    } else if (f.kind === 'username_unavailable') {
      setErrors({ username: USERNAME_UNAVAILABLE });
      setFocusTick((n) => n + 1);
    } else if (f.kind === 'password_policy') {
      setErrors({ password: passwordPolicyMessage(f.codes) });
      setFocusTick((n) => n + 1);
    }
    setMessage(writeFailureMessage(f));
  };

  const locked = unknown || submitting;

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title="إضافة تاجر"
      description="يُنشأ الفرع وحساب الدخول وموقع الاستلام معاً في خادم شهم."
      footer={
        <>
          <Button variant="outline" className="flex-1 sm:flex-none" onClick={close} disabled={submitting}>إلغاء</Button>
          <Button className="flex-1 sm:flex-none" onClick={() => void submit()} loading={submitting}>
            {unknown ? 'إعادة المحاولة' : 'إنشاء التاجر'}
          </Button>
        </>
      }
    >
      <div ref={formRef} className="space-y-5">
        {message && (
          <p role="alert" className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-medium ${unknown ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800'}`}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{unknown ? `${OUTCOME_UNKNOWN} لا يمكن تعديل النموذج حتى تُعرف النتيجة.` : message}</span>
          </p>
        )}
        <fieldset disabled={locked} className="space-y-5">
          <FormSection title="معلومات النشاط التجاري">
            <FormRow>
              <Field label="اسم النشاط التجاري" required error={errors.storeName} htmlFor="live-merchant-name">
                <Input id="live-merchant-name" value={form.storeName} maxLength={100} onChange={(e) => set('storeName', e.target.value)} aria-invalid={!!errors.storeName} />
              </Field>
              <Field label="فئة النشاط التجاري" required error={errors.categoryCode} htmlFor="live-merchant-category">
                <LiveCategorySelect id="live-merchant-category" value={form.categoryCode} onChange={(c) => set('categoryCode', c)} invalid={!!errors.categoryCode} />
              </Field>
            </FormRow>
            <FormRow>
              <Field label="رقم الهاتف" required error={errors.phone} hint={PHONE_HINT} htmlFor="live-merchant-phone">
                <PhoneField id="live-merchant-phone" value={form.phone} onChange={(v) => set('phone', v)} aria-invalid={!!errors.phone} />
              </Field>
            </FormRow>
          </FormSection>
          <LivePickupFields
            value={form.location}
            errors={{ areaId: errors.areaId, pickup: errors.pickup }}
            onChange={(patch) => { setForm((f) => ({ ...f, location: { ...f.location, ...patch } })); setErrors((e) => ({ ...e, areaId: undefined, pickup: undefined })); }}
          />
          <FormSection title="بيانات الدخول">
            <FormRow>
              <Field label="اسم المستخدم" required htmlFor="live-merchant-username" error={errors.username} hint={errors.username ? undefined : 'لتسجيل دخول التاجر: أحرف إنجليزية أو أرقام، ولا يتكرر بين الحسابات'}>
                <Input id="live-merchant-username" value={form.username} onChange={(e) => set('username', e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} aria-invalid={!!errors.username} className="rtl:text-right" />
              </Field>
              <Field label="كلمة المرور" required htmlFor="live-merchant-password" error={errors.password} hint={errors.password ? undefined : `${PASSWORD_HINT} لا تُحفظ في المتصفح.`}>
                <PasswordField id="live-merchant-password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="live-merchant-password-msg" />
              </Field>
            </FormRow>
          </FormSection>
        </fieldset>
      </div>
    </Dialog>
  );
}
