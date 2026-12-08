import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, PlugZap } from 'lucide-react';
import {
  EMPTY_EXTERNAL_DRAFT,
  isListedMerchant,
  merchantBlocker,
  validateExternalDraft,
  type ExternalDeliveryDirectoryPort,
  type ExternalDeliveryDraft,
  type ExternalDraftField,
} from '@/application/externalDelivery';
import { Button, Card } from '@/shared/components/ui';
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
 * «إنشاء توصيل خارجي» form (D-A107, revised 2026-12-08 / D-A108). Local state and required-field
 * checks only; Merchants and areas come from the real server through `port` (null = not connected:
 * clear state, never sample data). No server route creates or dispatches an Admin external order
 * yet, so «إنشاء الطلب وإرساله للتوزيع» stays disabled with the reason visible, and nothing ever
 * reports a saved, validated or dispatched order.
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

  const merchant = merchants.status === 'ready' ? merchants.value.find((m) => m.merchantId === draft.merchantId && isListedMerchant(m)) ?? null : null;
  const rows = destinations.status === 'ready' ? destinations.value : [];
  const destination = rows.find((d) => d.areaId === draft.areaId) ?? null;
  const pickupAreaLabel = merchant?.pickup ? rows.find((d) => d.areaId === merchant.pickup?.areaId)?.label ?? null : null;

  const allErrors = useMemo(() => validateExternalDraft(draft, merchant ? merchantBlocker(merchant) : null), [draft, merchant]);
  const errors = useMemo(
    () => Object.fromEntries(Object.entries(allErrors).filter(([k]) => showAll || touched.has(k as ExternalDraftField))),
    [allErrors, showAll, touched],
  );

  useEffect(() => {
    if (focusRequest > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  const update = (patch: Partial<ExternalDeliveryDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setComplete(false);
  };
  const blur = (field: ExternalDraftField) => setTouched((t) => (t.has(field) ? t : new Set([...t, field])));

  const check = () => {
    setShowAll(true);
    const valid = Object.keys(allErrors).length === 0;
    setComplete(valid);
    if (!valid) setFocusRequest((n) => n + 1);
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Card className="p-5">
        <p role="note" className="mb-5 flex items-center gap-2 text-xs text-ink-muted">
          <PlugZap className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
          إنشاء الطلب وإرساله للتوزيع غير متاح بعد: لا توجد في خادم شهم خدمة لإنشاء الطلب الخارجي ولا خدمة توزيع.
        </p>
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
            destination={draft.destination}
            buildingDetails={draft.buildingDetails}
            errors={errors}
            onDestination={(next) => { update({ destination: next, zoneConfirmed: false }); blur('destination'); }}
            onAddress={(position, address) =>
              setDraft((d) => (d.destination?.position === position ? { ...d, destination: { ...d.destination, address } } : d))
            }
            onBuilding={(buildingDetails) => update({ buildingDetails })}
            onBlur={blur}
          />
          <ZoneReviewSection
            destinations={destinations}
            merchantChosen={!!merchant}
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
                المدخلات مكتملة. لم يُنشأ أي طلب ولم يُرسل لأي كابتن: الخدمة غير موجودة في الخادم بعد.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" icon={<ClipboardCheck className="h-4 w-4" />} onClick={check}>التحقق من المدخلات</Button>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <Link to="/admin/orders" className={SECONDARY_LINK}>إلغاء</Link>
                <Button type="submit" disabled aria-describedby={CREATE_PENDING_ID}>إنشاء الطلب وإرساله للتوزيع</Button>
              </div>
            </div>
            <p id={CREATE_PENDING_ID} className="text-end text-xs text-ink-muted">
              معطّل حتى يوفّر الخادم إنشاء الطلب الخارجي وتسليمه لخدمة التوزيع.
            </p>
          </div>
        </form>
      </Card>
      <ReviewSummary draft={draft} merchant={merchant} destination={destination} pickupAreaLabel={pickupAreaLabel} />
    </div>
  );
}
