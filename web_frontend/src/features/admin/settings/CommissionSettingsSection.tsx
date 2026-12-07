import { PlugZap, Wallet } from 'lucide-react';
import { DEFAULT_COMMISSION_BP, formatPercentBp } from '@/domain/commission';
import { SettingsRow, SettingsSection } from '@/shared/components/ui';
import { CommissionPreview } from '../CommissionPreview';

/**
 * «إعدادات العمولة» (owner, 2026-12-06): the commission rate is a financial policy owned by the server
 * (Finance module); the browser neither stores nor changes it. Until the server exposes the setting,
 * this section says so and offers only a calculator on the approved default rate, clearly labelled.
 */
export function CommissionSettingsSection() {
  return (
    <SettingsSection title="إعدادات العمولة" icon={<Wallet className="h-5 w-5" />}>
      <SettingsRow
        label="نسبة عمولة شهم من رسوم التوصيل"
        description="تُدار على خادم شهم وتُطبَّق على الطلبات الجديدة فقط. تعديلها من هنا متاح بعد ربط الخدمة."
        readOnly
      >
        <span className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
          <PlugZap className="h-4 w-4" aria-hidden /> بانتظار ربط الخدمة
        </span>
      </SettingsRow>
      <div className="px-5 py-4">
        <p className="mb-2 text-sm font-bold">معاينة الحساب على النسبة الافتراضية المعتمدة (<span dir="ltr">{formatPercentBp(DEFAULT_COMMISSION_BP)}</span>)</p>
        <CommissionPreview bp={DEFAULT_COMMISSION_BP} />
        <p className="mt-2 text-xs text-ink-muted">آلة حاسبة للمعاينة فقط: لا تُسجّل أي عمولة ولا تغيّر أي رصيد.</p>
      </div>
    </SettingsSection>
  );
}
