import { useEffect, useState } from 'react';
import { Inbox, RotateCcw, Send } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { QUEUE_STATUS_LABELS, type QueueOrderView, type QueueStatus } from '@/application/adminDispatch';
import { formatMoney } from '@/domain/money';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { Badge, Button, Card, DataTable, EmptyState, Field, IconAction, PageHeader, RowActions, Select } from '@/shared/components/ui';
import { formatDateTime } from '@/shared/lib/format';
import { ExternalOrderBadge } from '../merchants/ExternalOrderBadge';
import { readFailureMessage } from '../merchants/messages';
import { useAdminRead } from '../merchants/useAdminRead';
import { LivePrivateOfferDialog } from './LivePrivateOfferDialog';

const HEADERS = ['الطلب', 'المتجر', 'منطقة التوصيل', 'أجرة التوصيل', 'أُنشئ', 'الحالة'];
const LEGEND = [
  { icon: <Send />, label: 'عرض خاص', description: 'عرض الطلب على كابتن مؤهل واحد لمدة دقيقتين. يُسند الطلب فقط إذا قبله الكابتن من تطبيقه.' },
];

type Filter = '' | QueueStatus;

/** Keeps a patched row only while it still matches the filter the list was read with. */
const matches = (row: QueueOrderView, filter: Filter) => filter === '' || row.status === filter;

/**
 * Live «مركز التوزيع» (`/admin/dispatch`, Slice C1, D-A117; review fix 2026-12-12). It reads the shared
 * queue from `GET /admin/orders/directory`: Merchant portal orders and Admin external orders («طلب خارجي», R7)
 * together, oldest first, as the server lists them. The status filter is sent to the server, which
 * filters by effective status before it cuts the ten-row page (D-A119). An order whose offer expired reads as
 * «بانتظار التوزيع» again, per the server.
 *
 * «عرض خاص» opens `LivePrivateOfferDialog`. After a confirmed offer, the affected row is replaced at
 * once with the server's answer, and the list is re-read quietly. Public broadcast and offer rounds
 * are not built (D-P46), so the page says nothing about them and never shows demo data. The demo
 * Distribution Center stays at `/demo/admin/dispatch` and never links here.
 */
export function LiveDispatchPage() {
  const port = useBackend()!.adminDispatch;
  const [filter, setFilter] = useState<Filter>('');
  const [page, setPage] = useState(1);
  const read = useAdminRead((signal) => port.queue({ status: filter || undefined, page }, signal), `dispatch-queue-${filter}-${page}`, 'dispatch-queue');
  const data = read.state.status === 'ok' ? read.state.value : null;
  usePageClamp(data, page, setPage);
  const [patched, setPatched] = useState<Record<string, QueueOrderView>>({});
  const [offering, setOffering] = useState<QueueOrderView | null>(null);

  // A new server answer replaces every local patch.
  useEffect(() => setPatched({}), [read.state]);

  const rows = data
    ? data.items.map((r) => patched[r.orderId] ?? r).filter((r) => matches(r, filter))
    : null;

  return (
    <>
      <PageHeader
        title="مركز التوزيع"
        description="الطلبات التي تنتظر كابتناً كما يسجّلها خادم شهم: طلبات التجار والطلبات الخارجية في قائمة واحدة، الأقدم أولاً. أرسل عرضاً خاصاً لكابتن مؤهل؛ الأهلية تُحسب على الخادم."
        actions={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload(true)} disabled={read.state.status === 'loading'}>تحديث</Button>}
      />
      <Card aria-busy={(read.busy && !!data) || undefined}>
        <div className="flex flex-wrap items-end gap-3 border-b border-cream-deep px-4 py-3">
          <Field label="الحالة" htmlFor="dispatch-filter">
            <Select id="dispatch-filter" className="w-56" value={filter} onChange={(e) => { setFilter(e.target.value as Filter); setPage(1); }}>
              <option value="">كل الطلبات المنتظرة</option>
              <option value="pending_dispatch">{QUEUE_STATUS_LABELS.pending_dispatch}</option>
              <option value="offered_privately">{QUEUE_STATUS_LABELS.offered_privately}</option>
            </Select>
          </Field>
        </div>
        {read.state.status === 'loading' && <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل قائمة التوزيع…</p>}
        {read.state.status === 'failed' && (
          <EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل قائمة التوزيع" description={readFailureMessage(read.state.failure)}
            action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload()}>إعادة المحاولة</Button>} />
        )}
        {rows && rows.length === 0 && <EmptyState icon={<Inbox className="h-6 w-6" />} title="لا توجد طلبات تنتظر التوزيع" />}
        {rows && rows.length > 0 && (
          <DataTable headers={HEADERS} actionsLegend={LEGEND} legendTitle="شرح إجراءات التوزيع" minWidth={900}
            toolbar={<span aria-live="polite">{data!.returnedCount} من {data!.total} طلب منتظر</span>}>
            {rows.map((o) => (
              <tr key={o.orderId}>
                <td className="px-4 py-3">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span dir="ltr" className="font-mono font-bold">{o.orderNumber}</span>
                    <ExternalOrderBadge origin={o.origin} />
                  </span>
                </td>
                <td className="px-4 py-3">{o.storeName}</td>
                <td className="px-4 py-3">{o.destinationLabel}</td>
                <td className="whitespace-nowrap px-4 py-3 font-bold">{formatMoney(o.fee)}</td>
                <td className="whitespace-nowrap px-4 py-3">{formatDateTime(o.createdAt)}</td>
                <td className="px-4 py-3">
                  {o.openOffer ? (
                    <span className="flex flex-col gap-1">
                      <Badge tone="info">{QUEUE_STATUS_LABELS.offered_privately}</Badge>
                      <span className="text-xs text-ink-soft">
                        {o.openOffer.captainName} · ينتهي <span className="whitespace-nowrap">{formatDateTime(o.openOffer.expiresAt)}</span>
                      </span>
                    </span>
                  ) : (
                    <Badge tone="warning">{QUEUE_STATUS_LABELS.pending_dispatch}</Badge>
                  )}
                </td>
                <RowActions>
                  <IconAction
                    icon={<Send />}
                    label={`عرض خاص — ${o.orderNumber}`}
                    tone="secondary"
                    onClick={() => setOffering(o)}
                    disabled={o.status !== 'pending_dispatch'}
                    disabledReason="يوجد عرض خاص قائم لهذا الطلب حتى تنتهي مدته"
                  />
                </RowActions>
              </tr>
            ))}
          </DataTable>
        )}
        {data && <TablePagination label="صفحات قائمة التوزيع" page={data.page} total={data.total} pageSize={data.pageSize} onPageChange={setPage} />}
      </Card>
      {offering && (
        <LivePrivateOfferDialog
          order={offering}
          onClose={() => setOffering(null)}
          onOffered={(row) => {
            setPatched((p) => ({ ...p, [row.orderId]: row }));
            read.reload(true);
          }}
          onQueueStale={() => read.reload(true)}
        />
      )}
    </>
  );
}
