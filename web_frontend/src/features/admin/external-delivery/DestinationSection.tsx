import { DESTINATION_ADDRESS_MAX, type ExternalDeliveryDraft, type ExternalDraftErrors } from '@/application/externalDelivery';
import { Field, FormRow, FormSection, Input } from '@/shared/components/ui';

type TextField = 'locality' | 'street' | 'building';

interface Props {
  draft: Pick<ExternalDeliveryDraft, TextField>;
  errors: ExternalDraftErrors;
  onChange: (field: TextField, value: string) => void;
  onBlur: (field: 'locality' | 'building' | 'destination') => void;
}

/**
 * Section B: the customer destination as the Merchant described it, typed by the Admin. Text only
 * in this phase — no map, map image or map button (Google search comes in a separately approved
 * phase).
 */
export function DestinationSection({ draft, errors, onChange, onBlur }: Props) {
  return (
    <FormSection title="ب. وجهة العميل">
      <p className="text-xs text-ink-muted">
        أدخل العنوان كما أرسله التاجر. البحث والاختيار عبر خرائط Google يُضاف في مرحلة لاحقة بموافقة منفصلة.
      </p>
      <FormRow>
        <Field label="منطقة العميل / الحي" required error={errors.locality}>
          <Input value={draft.locality} onChange={(e) => onChange('locality', e.target.value)} onBlur={() => onBlur('locality')} placeholder="مثل: خلدا" maxLength={DESTINATION_ADDRESS_MAX} aria-invalid={!!errors.locality} />
        </Field>
        <Field label="اسم الشارع" optional>
          <Input value={draft.street} onChange={(e) => onChange('street', e.target.value)} onBlur={() => onBlur('destination')} maxLength={DESTINATION_ADDRESS_MAX} />
        </Field>
      </FormRow>
      <FormRow>
        <Field label="البناية أو وصف العنوان" required error={errors.building ?? errors.destination} hint="اسم أو رقم البناية، الطابق، أو علامة مميزة قريبة.">
          <Input value={draft.building} onChange={(e) => onChange('building', e.target.value)} onBlur={() => onBlur('building')} maxLength={DESTINATION_ADDRESS_MAX} aria-invalid={!!(errors.building ?? errors.destination)} />
        </Field>
      </FormRow>
    </FormSection>
  );
}
