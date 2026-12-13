import { useId, useState } from 'react';
import type { OrderableAreaView } from '@/application/adminMerchants';
import { useBackend } from '@/app/backend';
import { Button, Field, SearchField } from '@/shared/components/ui';
import { fieldMessageId } from '@/shared/components/ui/Field';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { cn } from '@/shared/lib/cn';
import { readFailureMessage } from '../live/merchants/messages';
import { useAdminRead } from '../live/merchants/useAdminRead';

/**
 * The delivery area of an external order: ten orderable areas of one branch at a time, searched and paged
 * by the server, so every eligible area is reachable without downloading the catalogue. The choice belongs
 * to the form (`selected`) and stays while the Admin searches or pages; only picking another area changes
 * it. No fee is shown here: the quote is the only fee. Mount it with a `key` per branch.
 */
export function OrderableAreaPicker({ merchantId, selected, onChoose, error }: {
  merchantId: string;
  selected: OrderableAreaView | null;
  onChoose: (area: OrderableAreaView) => void;
  error?: string;
}) {
  const port = useBackend()!.adminMerchants;
  const id = useId();
  const [page, setPage] = useState(1);
  const search = useSearchTerm({ onApply: () => setPage(1) });
  const q = search.term;
  const read = useAdminRead((signal) => port.orderableAreas(merchantId, { q: q || undefined, page }, signal), `${page}:${q}`, merchantId);
  const data = read.state.status === 'ok' ? read.state.value : null;
  usePageClamp(data, page, setPage);

  if (data && data.total === 0 && !q && !selected) {
    return <p role="status" className="text-sm">لا توجد مناطق مغطاة بأسعار مفعّلة لهذا التاجر.</p>;
  }
  return (
    <Field label="منطقة التوصيل" required htmlFor={id} error={error}>
      <p role="status" className={cn('rounded-xl px-3 py-2 text-sm', selected ? 'bg-secondary-50 text-secondary' : 'bg-cream text-ink-soft')}>
        {selected ? <>المنطقة المختارة: <strong>{selected.label}</strong></> : 'لم تُختر منطقة بعد.'}
      </p>
      <SearchField id={id} label="بحث في مناطق التوصيل" placeholder="ابحث باسم المنطقة" maxLength={100} autoComplete="off" value={search.text}
        aria-invalid={!!error} aria-describedby={error ? fieldMessageId(id) : undefined} onChange={(e) => search.setText(e.target.value)} />
      {read.state.status === 'loading' && <p role="status" className="py-2 text-sm text-ink-muted">جارٍ تحميل المناطق…</p>}
      {read.state.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
          {readFailureMessage(read.state.failure)}
          <Button variant="ghost" size="sm" onClick={() => read.reload()}>إعادة المحاولة</Button>
        </div>
      )}
      {data && data.items.length === 0 && <p role="status" className="py-2 text-sm text-ink-muted">لا توجد منطقة مطابقة متاحة للطلب.</p>}
      {data && data.items.length > 0 && (
        <div role="radiogroup" aria-label="مناطق التوصيل المتاحة" aria-busy={read.busy || undefined} className="rounded-xl border border-cream-deep">
          <ul className="max-h-72 divide-y divide-cream-dark overflow-y-auto">
            {data.items.map((area) => (
              <li key={area.areaId}>
                <label className={cn('flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-cream', selected?.areaId === area.areaId && 'bg-secondary-50 font-bold')}>
                  <input type="radio" name={`${id}-area`} className="h-4 w-4 shrink-0 accent-primary" checked={selected?.areaId === area.areaId} onChange={() => onChoose(area)} />
                  <span className="min-w-0 break-words">{area.label}</span>
                </label>
              </li>
            ))}
          </ul>
          <TablePagination label="صفحات مناطق التوصيل" page={page} total={data.total} pageSize={data.pageSize} onPageChange={setPage} />
        </div>
      )}
    </Field>
  );
}
