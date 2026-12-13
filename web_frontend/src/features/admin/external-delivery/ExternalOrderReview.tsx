import type { ExternalOrderDraft, ExternalQuoteView } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';

/**
 * The review shown before an external order is created (R7): exactly the payload a confirm sends, with
 * the quoted fee. Creating the order puts it in the distribution queue; it does not mean a Captain accepted.
 */
export function ExternalOrderReview({ storeName, draft, quote, error }: {
  storeName: string;
  draft: ExternalOrderDraft;
  quote: ExternalQuoteView;
  error: string | null;
}) {
  const location = [draft.addressText, draft.buildingDetails].filter(Boolean).join('، ');
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid gap-2">
        <div><dt className="font-bold">التاجر</dt><dd>{storeName}</dd></div>
        <div><dt className="font-bold">المنطقة</dt><dd>{quote.label}</dd></div>
        <div><dt className="font-bold">موقع العميل</dt><dd>{location || 'نقطة محددة على الخريطة'}</dd></div>
        <div><dt className="font-bold">هاتف العميل</dt><dd dir={draft.customerPhone ? 'ltr' : undefined} className="text-start">{draft.customerPhone ?? 'غير مضاف'}</dd></div>
        <div><dt className="font-bold">ملاحظات التوصيل</dt><dd className="whitespace-pre-wrap">{draft.deliveryNotes ?? 'غير مضافة'}</dd></div>
        <div><dt className="font-bold">أجرة التوصيل</dt><dd>{formatMoney(quote.fee)}</dd></div>
      </dl>
      <p className="text-ink-muted">يُنشأ الطلب باسم الفرع ويدخل قائمة التوزيع، ويظهر للفرع أنه «أنشأه فريق شهم». إنشاء الطلب لا يعني أن كابتناً قبله.</p>
      {error && <p role="alert" className="font-bold text-red-800">{error}</p>}
    </div>
  );
}
