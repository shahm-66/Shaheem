import { DELIVERY_NOTES_MAX, type ExternalDraftErrors } from '@/application/externalDelivery';
import { Field, FormRow, FormSection, PhoneField, Textarea } from '@/shared/components/ui';

interface Props {
  customerPhone: string;
  notes: string;
  errors: ExternalDraftErrors;
  onPhone: (digits: string) => void;
  onNotes: (value: string) => void;
<<<<<<< HEAD
  onBlur: (field: 'customerPhone' | 'notes') => void;
}

/** Section D: optional customer phone and delivery notes. No customer name, account or chat content. */
export function CustomerSection({ customerPhone, notes, errors, onPhone, onNotes, onBlur }: Props) {
  return (
    <FormSection title="د. بيانات العميل">
      <FormRow>
        <Field label="هاتف العميل" optional error={errors.customerPhone} hint="اختياري. إن أُدخل: 10 أرقام تبدأ بـ 07.">
          <PhoneField value={customerPhone} onChange={onPhone} onBlur={() => onBlur('customerPhone')} aria-invalid={!!errors.customerPhone} />
        </Field>
        <Field label="ملاحظات التوصيل" optional error={errors.notes} hint="تعليمات للكابتن عند التسليم؛ لا تُنسخ محادثة واتساب.">
          <Textarea value={notes} onChange={(e) => onNotes(e.target.value)} onBlur={() => onBlur('notes')} maxLength={DELIVERY_NOTES_MAX} rows={2} aria-invalid={!!errors.notes} />
=======
}

/** Section D: optional customer phone and delivery notes. No customer name, account or chat content. */
export function CustomerSection({ customerPhone, notes, errors, onPhone, onNotes }: Props) {
  return (
    <FormSection title="بيانات العميل">
      <FormRow>
        <Field label="هاتف العميل" optional error={errors.customerPhone} hint="اختياري. إن أُدخل: 10 أرقام تبدأ بـ 07.">
          <PhoneField value={customerPhone} onChange={onPhone} aria-invalid={!!errors.customerPhone} />
        </Field>
        <Field label="ملاحظات التوصيل" optional error={errors.notes} hint="تعليمات للكابتن عند التسليم.">
          <Textarea value={notes} onChange={(e) => onNotes(e.target.value)} maxLength={DELIVERY_NOTES_MAX} rows={2} aria-invalid={!!errors.notes} />
>>>>>>> origin/merge/yousef-omar
        </Field>
      </FormRow>
    </FormSection>
  );
}
