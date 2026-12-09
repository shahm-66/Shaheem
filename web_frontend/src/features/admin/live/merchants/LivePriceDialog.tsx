import { useEffect, useState } from 'react';
import { useBackend } from '@/app/backend';
import type { PricingRowView } from '@/application/adminMerchants';
import { formatJodInput, formatMoney, parseJodInput } from '@/domain/money';
import { Button, Dialog, Field, Input, Toggle } from '@/shared/components/ui';
import { fieldMessage, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

/** The server's fee step: 0.500 JOD in fils (D-A95). */
export const FEE_STEP_FILS = 500;

/** Client check of the fee rule the server enforces: positive and a multiple of 0.500 JOD. */
export function feeError(fils: number | null): string | null {
  if (fils === null || fils <= 0) return 'أدخل سعراً صالحاً أكبر من صفر، مثل 2.500';
  if (fils % FEE_STEP_FILS !== 0) return fieldMessage('delivery_fee_step') ?? null;
  return null;
}

/**
 * Sets one destination's full fixed fee for this branch (`PUT …/pricing/{areaId}`). Price and coverage
 * are independent: saving a price never covers the area, and an inactive price keeps its value but
 * makes the destination unorderable. Existing orders and valid quotes keep their own fee.
 */
export function LivePriceDialog({ merchantId, row, onClose, onSaved }: { merchantId: string; row: PricingRowView | null; onClose: () => void; onSaved: (row: PricingRowView) => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<{ fee: number; active: boolean }>();
  const [value, setValue] = useState('');
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const resetAttempt = attempt.reset;

  useEffect(() => {
    setValue(row?.fee ? formatJodInput(row.fee) : '');
    setActive(row?.priceActive ?? true);
    setError(null);
    resetAttempt();
  }, [row?.areaId, row?.fee, row?.priceActive, resetAttempt]);

  const save = async () => {
    if (!row || !backend || saving) return;
    const fils = parseJodInput(value);
    const problem = feeError(fils);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    const out = await attempt.run({ fee: fils!, active }, (b, key) => backend.adminMerchants.setPrice(merchantId, row.areaId, b.fee, b.active, key));
    setSaving(false);
    if (out.ok) return onSaved(out.value);
    if (out.failure.kind === 'session') void backend.client.signOut();
    setError(out.failure.kind === 'invalid' ? fieldMessage(out.failure.fields.deliveryFeeFils) ?? writeFailureMessage(out.failure) : writeFailureMessage(out.failure));
  };

  return (
    <Dialog
      open={!!row}
      onClose={() => { if (!saving) onClose(); }}
      size="sm"
      title={row ? `سعر التوصيل إلى ${row.label}` : 'سعر التوصيل'}
      description={row?.fee ? `السعر الحالي ${formatMoney(row.fee)}` : 'لا يوجد سعر لهذه المنطقة بعد.'}
      footer={<><Button variant="outline" onClick={onClose} disabled={saving}>إلغاء</Button><Button onClick={() => void save()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'حفظ السعر'}</Button></>}
    >
      <div className="space-y-4">
        <Field label="رسوم التوصيل الكاملة (د.أ)" required htmlFor="live-fee" error={error ?? undefined} hint="رسوم ثابتة لهذا الفرع إلى هذه المنطقة، بخطوات 0.500 دينار.">
          <Input id="live-fee" value={value} inputMode="decimal" dir="ltr" className="rtl:text-right" onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} />
        </Field>
        <Toggle checked={active} onChange={setActive} label="السعر مفعّل" description="السعر الموقوف يبقى محفوظاً لكن المنطقة لا تُطلب." />
        {!row?.covered && <p className="rounded-xl bg-cream px-3 py-2 text-xs text-ink-soft">هذه المنطقة غير مغطاة لهذا الفرع. حفظ السعر لا يفعّل التغطية.</p>}
      </div>
    </Dialog>
  );
}
