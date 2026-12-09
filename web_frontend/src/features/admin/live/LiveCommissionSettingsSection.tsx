import { Wallet } from 'lucide-react';
import { DEFAULT_COMMISSION_BP, commissionFils, formatPercentBp } from '@/domain/commission';
import { formatExactFils } from '@/domain/money';
import { Badge, SettingsRow, SettingsSection } from '@/shared/components/ui';

/** The fixed, illustrative delivery fee of the example (2.500 JOD). Never an order's fee. */
export const COMMISSION_EXAMPLE_FEE_FILS = 2_500;

/** Status shown until the server provides the commission setting. */
export const COMMISSION_EDIT_UNAVAILABLE = 'تعديل العمولة غير متاح بعد';

/** Fils → "2.500 د.أ" from the digits; the example values are small, fixed and exact. */
const exact = (fils: number) => formatExactFils(String(fils)) ?? '';

/**
 * «إعدادات العمولة» on the real Admin settings (`/admin/settings`, commission settings review
 * 2026-12-09). The server has no commission setting yet (`GET/PATCH /admin/commission` and
 * `finance.commission_settings` are target design only), so this card is read-only: an
 * unavailable status and one fixed example at the approved default rate (`DEFAULT_COMMISSION_BP`).
 * It is not the server's current rate, takes no input, writes nothing and creates no debit or
 * revenue. The demo's editable rate stays at `/demo/admin/settings`.
 */
export function LiveCommissionSettingsSection() {
  const example = commissionFils(COMMISSION_EXAMPLE_FEE_FILS, DEFAULT_COMMISSION_BP);
  return (
    <SettingsSection
      title="إعدادات العمولة"
      icon={<Wallet className="h-5 w-5" />}
      description="لم تُربط إعدادات العمولة بخادم شهم بعد. القيم أدناه مثال توضيحي ثابت بالنسبة الافتراضية، وليست النسبة المطبّقة في الخادم، ولا تُنشئ أي خصم أو أرباح."
      actions={<Badge tone="warning">{COMMISSION_EDIT_UNAVAILABLE}</Badge>}
    >
      <SettingsRow label="رسوم التوصيل" description="مبلغ ثابت للمثال فقط." readOnly>
        <span dir="ltr">{exact(COMMISSION_EXAMPLE_FEE_FILS)}</span>
      </SettingsRow>
      <SettingsRow label="النسبة الافتراضية للمعاينة" description="تُحسب العمولة من رسوم التوصيل فقط، لا من مجموع الطلب." readOnly>
        <span dir="ltr">{formatPercentBp(DEFAULT_COMMISSION_BP)}</span>
      </SettingsRow>
      <SettingsRow label="عمولة المثال" readOnly>
        <span dir="ltr">{exact(example)}</span>
      </SettingsRow>
    </SettingsSection>
  );
}
