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

/**
 * Section E: what the Admin entered, side by side with what the server reported. The fee appears
 * only when the server's pricing read has an active price for the chosen destination; nothing is
 * estimated, and the order is never described as created.
 */
export function ReviewSummary({ draft, merchant, destination, pickupAreaLabel }: Props) {
  const address = destinationText(draft);
  const fee = destination?.orderable && destination.deliveryFeeFils !== null ? destination.deliveryFeeFils : null;
  return (
    <Card className="lg:sticky lg:top-4" aria-labelledby="external-review-title">
      <CardHeader title={<span id="external-review-title">هـ. المراجعة والسعر</span>} />
      <dl className="divide-y divide-cream-dark px-5 py-2">
        <DetailRow label="التاجر">{merchant?.storeName ?? EMPTY}</DetailRow>
        <DetailRow label="الفرع">{merchant ? 'نقطة الاستلام' : EMPTY}</DetailRow>
        <DetailRow label="عنوان الاستلام">{merchant?.pickup ? pickupAreaLabel ?? 'نقطة الاستلام المحفوظة' : EMPTY}</DetailRow>
        <DetailRow label="وجهة العميل">{address ? <span className="break-words">{address}</span> : EMPTY}</DetailRow>
        <DetailRow label="منطقة التوصيل">{destination?.label ?? EMPTY}</DetailRow>
        <DetailRow label="مراجعة المنطقة">
          {destination && draft.zoneConfirmed ? <Badge tone="info">اختيار يدوي من الإدارة</Badge> : <Badge tone="neutral">لم تُراجَع</Badge>}
        </DetailRow>
        <DetailRow label="سعر التوصيل">
          {fee !== null ? <span className="text-base font-extrabold">{formatMoney(fee)}</span> : <span className="text-ink-muted">—</span>}
        </DetailRow>
      </dl>
      <p className="border-t border-cream-dark px-5 py-3 text-xs text-ink-muted">
        {fee !== null
          ? 'السعر المضبوط لهذا التاجر في هذه المنطقة كما يقرؤه خادم شهم. يثبّت الخادم الأجرة عند إنشاء الطلب.'
          : 'سيُؤكَّد سعر التوصيل بعد ربط الخادم.'}
      </p>
    </Card>
  );
}
