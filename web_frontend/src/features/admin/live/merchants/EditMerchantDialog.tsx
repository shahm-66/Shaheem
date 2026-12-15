import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView, PickupDraft, ProfileDraft } from '@/application/adminMerchants';
import { isValidPhone, normalizePhone, PHONE_ERROR } from '@/domain/phone';
import { Button, Dialog, Field, FormRow, FormSection, Input, PhoneField, PHONE_HINT } from '@/shared/components/ui';
import { LiveCategorySelect } from './LiveCategorySelect';
import { isUsablePoint, LivePickupFields, type LivePickupValue } from './LivePickupFields';
import { fieldMessage, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

type Status = { tone: 'ok' | 'error' | 'warn'; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  const tones = { ok: 'bg-secondary-50 text-secondary', error: 'bg-red-50 text-red-800', warn: 'bg-amber-50 text-amber-900' };
  return (
    <p role={status.tone === 'ok' ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-medium ${tones[status.tone]}`}>
      {status.tone === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
      {status.text}
    </p>
  );
}

/**
 * «تعديل بيانات التاجر» on the real API (2026-12-08): two independent parts, each with its own save and
 * its own result, so one can succeed while the other fails and both outcomes stay visible.
 *
 * - Business details (`PATCH /admin/merchants/{id}`): name, category, phone. The commercial status is
 *   sent unchanged from the latest read, and `expectedUpdatedAt` makes the server refuse the save if
 *   another change happened since, so a stale form never reverts it. A refusal reloads the branch.
 * - Pickup (`PATCH /admin/merchants/{id}/pickup`): area and point; for an older branch with no pickup
 *   this creates it. Orders keep their own pickup snapshot.
 *
 * The username, the sign-in status and the password are separate actions in the details drawer.
 */
export function EditMerchantDialog({ merchant, onClose, onSaved }: { merchant: AdminMerchantView | null; onClose: () => void; onSaved: (m: AdminMerchantView) => void }) {
  const backend = useBackend();
  const [base, setBase] = useState<AdminMerchantView | null>(merchant);
  const [profile, setProfile] = useState({ storeName: '', categoryCode: null as string | null, phone: '' });
  const [location, setLocation] = useState<LivePickupValue>({ governorateId: null, areaId: null, pickup: null, pickupSource: null });
  const [profileErrors, setProfileErrors] = useState<Partial<Record<'storeName' | 'categoryCode' | 'phone', string>>>({});
  const [pickupErrors, setPickupErrors] = useState<{ areaId?: string; pickup?: string }>({});
  const [profileStatus, setProfileStatus] = useState<Status>(null);
  const [pickupStatus, setPickupStatus] = useState<Status>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPickup, setSavingPickup] = useState(false);
  const profileAttempt = useWriteAttempt<ProfileDraft>();
  const pickupAttempt = useWriteAttempt<PickupDraft>();

  const load = (m: AdminMerchantView) => {
    setBase(m);
    setProfile({ storeName: m.storeName, categoryCode: m.categoryCode, phone: m.phone });
    setLocation({ governorateId: m.pickup?.governorateId ?? null, areaId: m.pickup?.areaId ?? null, pickup: m.pickup ? { lat: m.pickup.lat, lng: m.pickup.lng } : null, pickupSource: null });
  };

  useEffect(() => {
    if (!merchant) return;
    load(merchant);
    setProfileErrors({});
    setPickupErrors({});
    setProfileStatus(null);
    setPickupStatus(null);
    profileAttempt.reset();
    pickupAttempt.reset();
    // Only when another branch is opened; later updates of the same branch keep the typed values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchant?.merchantId]);

  if (!merchant || !base || !backend) return null;
  const port = backend.adminMerchants;

  const saveProfile = async () => {
    if (savingProfile) return;
    const e: typeof profileErrors = {};
    if (!profile.storeName.trim()) e.storeName = fieldMessage('store_name_required');
    if (profile.categoryCode === null && base.categoryCode !== null) e.categoryCode = fieldMessage('category_required');
    if (!isValidPhone(profile.phone)) e.phone = PHONE_ERROR;
    setProfileErrors(e);
    if (Object.keys(e).length) return;
    setSavingProfile(true);
    setProfileStatus(null);
    const draft: ProfileDraft = {
      storeName: profile.storeName.trim(), categoryCode: profile.categoryCode, phone: normalizePhone(profile.phone),
      active: base.active, expectedUpdatedAt: base.updatedAt,
    };
    const out = await profileAttempt.run(draft, (body, key) => port.updateProfile(base.merchantId, body, key));
    setSavingProfile(false);
    if (out.ok) {
      setBase(out.value);
      onSaved(out.value);
      setProfileStatus({ tone: 'ok', text: 'تم حفظ بيانات النشاط التجاري.' });
      return;
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    if (f.kind === 'stale') {
      // Someone else changed the branch: show the current values instead of overwriting them.
      const latest = await port.merchant(base.merchantId);
      if (latest.ok) {
        load(latest.value);
        onSaved(latest.value);
      }
    }
    if (f.kind === 'invalid') {
      setProfileErrors({ storeName: fieldMessage(f.fields.storeName), categoryCode: fieldMessage(f.fields.categoryCode), phone: fieldMessage(f.fields.phoneNumber) });
    }
    setProfileStatus({ tone: f.kind === 'stale' || profileAttempt.unresolved() ? 'warn' : 'error', text: writeFailureMessage(f) });
  };

  const savePickup = async () => {
    if (savingPickup) return;
    const e: typeof pickupErrors = {};
    if (!location.areaId) e.areaId = fieldMessage('area_required');
    if (!isUsablePoint(location.pickup)) e.pickup = fieldMessage('coordinates_required');
    setPickupErrors(e);
    if (Object.keys(e).length) return;
    setSavingPickup(true);
    setPickupStatus(null);
    const point = location.pickup!;
    // A point chosen in this form carries its source; the loaded point is sent unchanged without one (the server keeps
    // its recorded provenance and refuses a moved point that has none).
    const out = await pickupAttempt.run({ areaId: location.areaId!, lat: point.lat, lng: point.lng, source: location.pickupSource },
      (body, key) => port.updatePickup(base.merchantId, body, key));
    setSavingPickup(false);
    if (out.ok) {
      setBase(out.value);
      onSaved(out.value);
      setPickupStatus({ tone: 'ok', text: 'تم حفظ موقع الاستلام. الطلبات السابقة تحتفظ بموقعها المسجل.' });
      return;
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    if (f.kind === 'invalid') setPickupErrors({ areaId: fieldMessage(f.fields.areaId), pickup: fieldMessage(f.fields.coordinates ?? f.fields.source) });
    setPickupStatus({ tone: pickupAttempt.unresolved() ? 'warn' : 'error', text: writeFailureMessage(f) });
  };

  return (
    <Dialog
      open
      onClose={() => { if (!savingProfile && !savingPickup) onClose(); }}
      size="lg"
      title={`تعديل بيانات ${base.storeName}`}
      description="لكل قسم زر حفظ مستقل. تفعيل الطلبات وحساب الدخول من نافذة التفاصيل."
      footer={<Button variant="outline" onClick={onClose} disabled={savingProfile || savingPickup}>إغلاق</Button>}
    >
      <div className="space-y-6">
        <section className="space-y-4" aria-label="بيانات النشاط التجاري">
          <FormSection title="معلومات النشاط التجاري">
            <FormRow>
              <Field label="اسم النشاط التجاري" required error={profileErrors.storeName} htmlFor="edit-merchant-name">
                <Input id="edit-merchant-name" value={profile.storeName} maxLength={100} onChange={(e) => setProfile((p) => ({ ...p, storeName: e.target.value }))} aria-invalid={!!profileErrors.storeName} />
              </Field>
              <Field label="فئة النشاط التجاري" required error={profileErrors.categoryCode} htmlFor="edit-merchant-category"
                hint={base.categorySelectable ? undefined : 'الفئة الحالية سابقة أو غير محددة. يمكن الإبقاء عليها أو اختيار فئة متاحة.'}>
                <LiveCategorySelect id="edit-merchant-category" value={profile.categoryCode} stored={base.categoryCode} storedLabel={base.categoryLabel}
                  onChange={(c) => setProfile((p) => ({ ...p, categoryCode: c }))} invalid={!!profileErrors.categoryCode} />
              </Field>
            </FormRow>
            <FormRow>
              <Field label="رقم الهاتف" required error={profileErrors.phone} hint={PHONE_HINT} htmlFor="edit-merchant-phone">
                <PhoneField id="edit-merchant-phone" value={profile.phone} onChange={(v) => setProfile((p) => ({ ...p, phone: v }))} aria-invalid={!!profileErrors.phone} />
              </Field>
            </FormRow>
          </FormSection>
          <StatusLine status={profileStatus} />
          <div className="flex justify-end">
            <Button onClick={() => void saveProfile()} loading={savingProfile}>{profileAttempt.unresolved() ? 'إعادة المحاولة' : 'حفظ بيانات النشاط'}</Button>
          </div>
        </section>
        <section className="space-y-4 border-t border-cream-deep pt-5" aria-label="موقع الاستلام">
          {!base.pickup && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">لا يوجد موقع استلام محفوظ لهذا الفرع (سجل قديم). الحفظ هنا يضيفه.</p>
          )}
          <LivePickupFields
            key={base.merchantId}
            value={location}
            errors={pickupErrors}
            onChange={(patch) => { setLocation((l) => ({ ...l, ...patch })); setPickupErrors({}); }}
          />
          <StatusLine status={pickupStatus} />
          <div className="flex justify-end">
            <Button onClick={() => void savePickup()} loading={savingPickup}>{pickupAttempt.unresolved() ? 'إعادة المحاولة' : 'حفظ موقع الاستلام'}</Button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
