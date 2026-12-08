import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, PlugZap } from 'lucide-react';
import {
  EMPTY_EXTERNAL_DRAFT,
  validateExternalDraft,
  type ExternalDeliveryDirectoryPort,
  type ExternalDeliveryDraft,
  type ExternalDraftField,
} from '@/application/externalDelivery';
import { Badge, Button, Card } from '@/shared/components/ui';
import { CustomerSection } from './CustomerSection';
import { DestinationSection } from './DestinationSection';
import { MerchantSection } from './MerchantSection';
import { ReviewSummary } from './ReviewSummary';
import { ZoneReviewSection } from './ZoneReviewSection';
import { useExternalDeliveryDirectory } from './useExternalDeliveryDirectory';

const CREATE_PENDING_ID = 'external-create-pending';
const SECONDARY_LINK =
  'inline-flex h-10 items-center justify-center rounded-xl border border-cream-deep bg-white px-4 text-sm font-bold text-ink hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300';

/**
 * «إنشاء توصيل خارجي» form. Local state and required-field/format checks only; reads come from the
 * real server through `port` (null = not connected → empty states, never sample data). No server
 * route creates an Admin external order yet, so «إنشاء الطلب» stays disabled with the reason
 * visible, and nothing ever reports an order as saved, validated or dispatched.
 */
export function ExternalDeliveryForm({ port }: { port: ExternalDeliveryDirectoryPort | null }) {
  const [draft, setDraft] = useState<ExternalDeliveryDraft>(EMPTY_EXTERNAL_DRAFT);
  const [touched, setTouched] = useState<ReadonlySet<ExternalDraftField>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [complete, setComplete] = useState(false);
  /** Bumped by «التحقق من المدخلات» when something is invalid: focus moves after the errors render. */
  const [focusRequest, setFocusRequest] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const { merchants, destinations, reloadMerchants, reloadDestinations } = useExternalDeliveryDirectory(port, draft.merchantId);

  const allErrors = useMemo(() => validateExternalDraft(draft), [draft]);
  const errors = useMemo(
    () => Object.fromEntries(Object.entries(allErrors).filter(([k]) => showAll || touched.has(k as ExternalDraftField))),
    [allErrors, showAll, touched],
  );

  const merchant = merchants.status === 'ready' ? merchants.value.find((m) => m.merchantId === draft.merchantId) ?? null : null;
  const rows = destinations.status === 'ready' ? destinations.value : [];
  const destination = rows.find((d) => d.areaId === draft.areaId) ?? null;
  const pickupAreaLabel = merchant?.pickup ? rows.find((d) => d.areaId === merchant.pickup?.areaId)?.label ?? null : null;

  const update = (patch: Partial<ExternalDeliveryDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setComplete(false);
  };
  const blur = (field: ExternalDraftField) => setTouched((t) => (t.has(field) ? t : new Set([...t, field])));

  useEffect(() => {
    if (focusRequest > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  const check = () => {
    setShowAll(true);
    const valid = Object.keys(allErrors).length === 0;
    setComplete(valid);
    if (!valid) setFocusRequest((n) => n + 1);
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Card className="p-5">
        <div className="mb-5 flex flex-wrap items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <PlugZap className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">
            <Badge tone="warning" className="me-2">بانتظار ربط الخادم</Badge>
            شاشة للمراجعة: لا يُنشأ أي طلب ولا يُرسل لأي كابتن حتى تُربط خدمة إنشاء الطلب في خادم شهم.
          </p>
        </div>
        <form ref={formRef} noValidate onSubmit={(e) => e.preventDefault()} className="space-y-6" aria-label="إنشاء توصيل خارجي">
          <MerchantSection
            merchants={merchants}
            destinations={destinations}
            merchantId={draft.merchantId}
            error={errors.merchantId}
            onSelect={(merchantId) => update({ merchantId, areaId: '', zoneConfirmed: false })}
            onBlur={() => blur('merchantId')}
            onRetry={() => void reloadMerchants()}
          />
          <DestinationSection
            draft={draft}
            errors={errors}
            onChange={(field, value) => update({ [field]: value })}
            onBlur={blur}
          />
          <ZoneReviewSection
            destinations={destinations}
            merchantChosen={!!draft.merchantId}
            areaId={draft.areaId}
            confirmed={draft.zoneConfirmed}
            errors={errors}
            onArea={(areaId) => update({ areaId, zoneConfirmed: false })}
            onConfirm={(zoneConfirmed) => update({ zoneConfirmed })}
            onBlur={blur}
            onRetry={() => void reloadDestinations()}
          />
          <CustomerSection
            customerPhone={draft.customerPhone}
            notes={draft.notes}
            errors={errors}
            onPhone={(customerPhone) => update({ customerPhone })}
            onNotes={(notes) => update({ notes })}
            onBlur={blur}
          />

          <div className="space-y-3 border-t border-cream-dark pt-5">
            {complete && (
              <p role="status" className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
                المدخلات مكتملة. لم يُنشأ أي طلب: إنشاء الطلب بانتظار ربط الخادم.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Link to="/admin/orders" className={SECONDARY_LINK}>إلغاء</Link>
              <Button variant="outline" icon={<ClipboardCheck className="h-4 w-4" />} onClick={check}>التحقق من المدخلات</Button>
              <Button type="submit" disabled aria-describedby={CREATE_PENDING_ID}>إنشاء الطلب</Button>
            </div>
            <p id={CREATE_PENDING_ID} className="text-end text-xs text-ink-muted">
              «إنشاء الطلب» غير متاح بعد: لا توجد خدمة في الخادم تنشئ التوصيل الخارجي وتتحقق من المنطقة.
            </p>
          </div>
        </form>
      </Card>
      <ReviewSummary draft={draft} merchant={merchant} destination={destination} pickupAreaLabel={pickupAreaLabel} />
    </div>
  );
}
