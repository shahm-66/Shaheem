import { useId } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, RefreshCw, TriangleAlert } from 'lucide-react';
import { directoryFailureMessage, isListedMerchant, merchantBlocker, type ExternalDestinationOption, type ExternalMerchantOption } from '@/application/externalDelivery';
import { Button, FormSection } from '@/shared/components/ui';
import { MerchantCombobox } from './MerchantCombobox';
import type { DirectoryLoad } from './useExternalDeliveryDirectory';

interface Props {
  merchants: DirectoryLoad<ExternalMerchantOption[]>;
  destinations: DirectoryLoad<ExternalDestinationOption[]>;
  merchantId: string;
  error?: string;
  onSelect: (merchantId: string) => void;
  onBlur: () => void;
  onRetry: () => void;
}

/**
 * Section A: a registered, active Merchant from the server and its pickup branch. A Merchant is one
 * branch with one pickup point (D-A94, kept by the owner 2026-12-08), so the branch is selected
 * automatically and shown read-only; it can never belong to another Merchant. Suspended Merchants
 * are not offered; a Merchant without a usable pickup point blocks the order with a way to fix it.
 */
export function MerchantSection({ merchants, destinations, merchantId, error, onSelect, onBlur, onRetry }: Props) {
  const controlId = useId();
  const listed = merchants.status === 'ready' ? merchants.value.filter(isListedMerchant) : [];
  const selected = listed.find((m) => m.merchantId === merchantId) ?? null;

  return (
    <FormSection title="أ. التاجر ونقطة الاستلام">
      {merchants.status === 'ready' && listed.length > 0 ? (
        <div className="space-y-1.5">
          <label htmlFor={controlId} className="flex items-center gap-2 text-sm font-bold text-ink">
            التاجر
            <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-bold text-primary">مطلوب</span>
          </label>
          <MerchantCombobox id={controlId} merchants={listed} value={merchantId} onChange={onSelect} onBlur={onBlur} invalid={!!error} describedBy={error ? `${controlId}-msg` : undefined} />
          {error && <p id={`${controlId}-msg`} role="alert" className="text-[13px] font-medium text-red-700">{error}</p>}
        </div>
      ) : (
        <DirectoryState merchants={merchants} onRetry={onRetry} />
      )}
      {selected && <PickupSummary merchant={selected} destinations={destinations} />}
    </FormSection>
  );
}

/** The auto-selected branch: its name, pickup area (server label) and, secondarily, its coordinates. */
function PickupSummary({ merchant, destinations }: { merchant: ExternalMerchantOption; destinations: DirectoryLoad<ExternalDestinationOption[]> }) {
  const blocker = merchantBlocker(merchant);
  if (blocker) {
    return (
      <div role="alert" className="flex flex-wrap items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1">
          {blocker}. لا يمكن إنشاء الطلب قبل ضبط نقطة استلام صالحة لهذا التاجر.{' '}
          <Link to="/admin/merchants" className="font-bold underline underline-offset-2">فتح صفحة التجار</Link>
        </p>
      </div>
    );
  }
  const pickup = merchant.pickup!;
  const area = destinations.status === 'ready' ? destinations.value.find((d) => d.areaId === pickup.areaId)?.label : undefined;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-cream-dark bg-cream/50 px-4 py-3 text-sm" aria-label="نقطة الاستلام">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0">
        <p className="font-bold text-ink">{merchant.storeName} — الفرع الوحيد</p>
        <p className="text-ink-soft">{area ?? (destinations.status === 'loading' ? 'جارٍ قراءة منطقة الاستلام…' : 'نقطة الاستلام المحفوظة')}</p>
        <p className="text-xs text-ink-muted">
          <span dir="ltr">{pickup.latitude.toFixed(5)}, {pickup.longitude.toFixed(5)}</span> · من بيانات التاجر على الخادم
        </p>
      </div>
    </div>
  );
}

/** Distinct, compact states: not configured, loading, failed (retry) and genuinely empty. */
function DirectoryState({ merchants, onRetry }: { merchants: DirectoryLoad<ExternalMerchantOption[]>; onRetry: () => void }) {
  const box = 'rounded-xl border px-4 py-3 text-sm';
  if (merchants.status === 'unconnected') {
    return (
      <p role="status" className={`${box} border-cream-deep bg-cream/60 text-ink-soft`}>
        خادم شهم غير مربوط هنا (<span dir="ltr">VITE_SHAHM_API_BASE_URL</span> غير مضبوط)، لذلك لا تُعرض قائمة التجار. لا تُستخدم بيانات تجريبية.
      </p>
    );
  }
  if (merchants.status === 'loading' || merchants.status === 'idle') return <p role="status" className="text-sm text-ink-muted">جارٍ تحميل التجار من الخادم…</p>;
  if (merchants.status === 'failed') {
    return (
      <div role="alert" className={`${box} flex flex-wrap items-center justify-between gap-2 border-red-200 bg-red-50 text-red-800`}>
        <span>تعذّر تحميل التجار: {directoryFailureMessage(merchants.failure)}</span>
        <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
      </div>
    );
  }
  return (
    <p role="status" className={`${box} border-cream-deep bg-cream/60 text-ink-soft`}>
      لا يوجد تاجر مفعّل على الخادم بعد. أضف التاجر أو فعّله من{' '}
      <Link to="/admin/merchants" className="font-bold text-primary underline underline-offset-2">صفحة التجار</Link>.
    </p>
  );
}
