import { destinationText, type ExternalDeliveryDraft, type ExternalDestinationOption, type ExternalMerchantOption } from '@/application/externalDelivery';
import { formatMoney } from '@/domain/money';
import { Badge, Card, CardHeader, DetailRow } from '@/shared/components/ui';

interface Props {
  draft: ExternalDeliveryDraft;
  merchant: ExternalMerchantOption | null;
  destination: ExternalDestinationOption | null;
  pickupAreaLabel: string | null;
}

const EMPTY = <span className="text-ink-muted">—</span>;
/** Owner 2026-12-08: payout and commission come only from the server, which has no such service yet. */
const COMMISSION_PENDING = <span className="text-xs font-bold text-amber-800">بانتظار ربط خدمة العمولة</span>;

/**
 * Section E: what the Admin chose, then the money with separate labels. The delivery fee is the
 * server's active configured price for the chosen area; the Captain's payout and SHAHM's commission
 * are never estimated in the browser (D-A104) and stay pending until the server returns them.
 */
export function ReviewSummary({ draft, merchant, destination, pickupAreaLabel }: Props) {
  const address = destinationText(draft);
  const fee = destination?.orderable && destination.deliveryFeeFils !== null ? destination.deliveryFeeFils : null;
  return (
    <Card className="lg:sticky lg:top-4" aria-labelledby="external-review-title">
      <CardHeader title={<span id="external-review-title">هـ. المراجعة</span>} />
      <dl className="divide-y divide-cream-dark px-5 py-1">
        <DetailRow label="التاجر">{merchant?.storeName ?? EMPTY}</DetailRow>
        <DetailRow label="الاستلام">{merchant?.pickup ? pickupAreaLabel ?? 'نقطة الاستلام المحفوظة' : EMPTY}</DetailRow>
        <DetailRow label="موقع العميل">{draft.destination ? <span className="break-words">{address || 'محدد على الخريطة'}</span> : EMPTY}</DetailRow>
        <DetailRow label="منطقة التوصيل">{destination?.label ?? EMPTY}</DetailRow>
        <DetailRow label="مراجعة الإدارة">{destination && draft.zoneConfirmed ? <Badge tone="info">تم التأكيد</Badge> : <Badge tone="neutral">لم تُؤكَّد</Badge>}</DetailRow>
        <DetailRow label="هاتف العميل">{draft.customerPhone ? <span dir="ltr">{draft.customerPhone}</span> : <span className="text-ink-muted">غير مضاف</span>}</DetailRow>
      </dl>
      <div className="border-t border-cream-dark bg-cream/40 px-5 py-2">
        <h3 className="pt-1 text-xs font-extrabold text-ink-muted">المبالغ</h3>
        <dl className="divide-y divide-cream-dark">
          <DetailRow label="أجرة التوصيل">{fee !== null ? <span className="text-base font-extrabold">{formatMoney(fee)}</span> : EMPTY}</DetailRow>
          <DetailRow label="مستحق الكابتن">{COMMISSION_PENDING}</DetailRow>
          <DetailRow label="عمولة شهم">{COMMISSION_PENDING}</DetailRow>
        </dl>
        <p className="pb-2 text-xs text-ink-muted">
          {fee !== null
            ? 'الأجرة هي السعر المضبوط لهذا التاجر في المنطقة كما يقرؤه خادم شهم، ويعيد الخادم التحقق منها عند الإنشاء.'
            : 'تظهر الأجرة بعد اختيار منطقة مسعّرة من الخادم.'}
        </p>
      </div>
    </Card>
  );
}
