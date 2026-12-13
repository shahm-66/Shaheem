import { useState } from 'react';
import { MinusCircle, PlusCircle, RotateCcw, Users } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { CaptainWalletView, WalletOperationKind } from '@/application/adminCaptainWallets';
import { formatExactFils } from '@/domain/money';
import { Badge, Button, Card, DataTable, EmptyState, IconAction, PageHeader, RowActions } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { readFailureMessage } from '../merchants/messages';
import { useAdminRead } from '../merchants/useAdminRead';
import { LiveWalletOperationDialog } from './LiveWalletOperationDialog';

const HEADERS = ['الكابتن', 'اسم المستخدم', 'الرصيد', 'شرط الرصيد', 'الحساب'];
const LEGEND = [
  { icon: <PlusCircle />, label: 'شحن المحفظة', description: 'إضافة رصيد بعد استلام المبلغ خارج النظام. لا يوجد حد أعلى للشحن.' },
  { icon: <MinusCircle />, label: 'خصم من المحفظة', description: 'تسوية إدارية بسبب مكتوب. قد يصبح الرصيد سالباً. ليست من أرباح شهم.' },
];

/**
 * Live Captain wallets (`/admin/wallets`, D-A109, 2026-12-09), read from `GET /admin/captains/directory`.
 * Row actions «شحن المحفظة» and «خصم من المحفظة» (Omar's table actions, D-A109/D-A110) open
 * `LiveWalletOperationDialog`; after a confirmed write the list is re-read from the server. Each balance is the server's exact signed fils text shown with three
 * decimals (legacy values beyond the JavaScript safe range included; an unreadable one shows
 * «غير متاح» on its row only). The badge is the server's balance check `walletAllowsNewWork`
 * (above −1.000 JOD): one wallet criterion — it neither assigns work nor activates an account.
 * The page computes neither and never shows a cap, a hold or demo money. «تحديث» re-reads the server.
 * The debit action stays enabled at zero or below: a debit may make the balance negative (D-A109).
 */
export function LiveCaptainWalletsPage() {
  const port = useBackend()!.adminCaptainWallets;
  const [page, setPage] = useState(1);
  const read = useAdminRead((signal) => port.list(page, signal), `captain-wallets:${page}`, 'captain-wallets');
  const data = read.state.status === 'ok' ? read.state.value : null;
  usePageClamp(data, page, setPage);
  const [action, setAction] = useState<{ row: CaptainWalletView; kind: WalletOperationKind } | null>(null);

  return (
    <>
      <PageHeader
        title="محافظ الكباتن"
        description="الأرصدة كما يسجّلها خادم شهم بالدينار الأردني (ثلاث خانات عشرية). يمكن أن يكون الرصيد سالباً. شرط الرصيد يتحقق عندما يكون الرصيد أعلى من سالب 1.000 د.أ، وهو شرط واحد من شروط استلام الطلبات الجديدة: لا يُسند طلبات ولا يفعّل حساباً. الشحن والخصم يُنفَّذان على الخادم ويُسجَّلان في سجل الحركات."
        actions={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload(true)} disabled={read.state.status === 'loading'}>تحديث</Button>}
      />
      <Card aria-busy={(read.busy && !!data) || undefined}>
        {read.state.status === 'loading' && <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل المحافظ…</p>}
        {read.state.status === 'failed' && (
          <EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل المحافظ" description={readFailureMessage(read.state.failure)}
            action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload()}>إعادة المحاولة</Button>} />
        )}
        {data && data.items.length === 0 && <EmptyState icon={<Users className="h-6 w-6" />} title="لا يوجد كباتن بعد" />}
        {data && data.items.length > 0 && (
          <DataTable headers={HEADERS} actionsLegend={LEGEND} legendTitle="شرح إجراءات المحفظة" minWidth={820}
            toolbar={<span aria-live="polite">{data.returnedCount} من {data.total} محفظة</span>}>
            {data.items.map((c) => (
              <tr key={c.userId}>
                <td className="whitespace-nowrap px-4 py-3 font-bold">{c.fullName}</td>
                <td className="px-4 py-3"><span dir="ltr">{c.username}</span></td>
                <td className="whitespace-nowrap px-4 py-3">
                  {(() => {
                    const shown = c.balanceExact === null ? null : formatExactFils(c.balanceExact);
                    return shown === null
                      ? <span className="text-ink-muted">غير متاح</span>
                      : <span dir="ltr" className={c.balanceExact!.startsWith('-') ? 'font-bold text-red-800' : 'font-bold'}>{shown}</span>;
                  })()}
                </td>
                <td className="px-4 py-3">
                  {c.allowsNewWork
                    ? <Badge tone="success">الرصيد يحقق الشرط</Badge>
                    : <Badge tone="danger">الرصيد دون الحد</Badge>}
                </td>
                <td className="px-4 py-3">{c.active ? <Badge tone="neutral">نشط</Badge> : <Badge tone="warning">موقوف الدخول</Badge>}</td>
                <RowActions>
                  <IconAction icon={<PlusCircle />} label={`شحن المحفظة — ${c.fullName}`} tone="secondary" onClick={() => setAction({ row: c, kind: 'recharge' })} />
                  <IconAction icon={<MinusCircle />} label={`خصم من المحفظة — ${c.fullName}`} tone="danger" onClick={() => setAction({ row: c, kind: 'debit' })} />
                </RowActions>
              </tr>
            ))}
          </DataTable>
        )}
        {data && <TablePagination label="صفحات محافظ الكباتن" page={data.page} total={data.total} pageSize={data.pageSize} onPageChange={setPage} />}
      </Card>
      {action && (
        <LiveWalletOperationDialog row={action.row} kind={action.kind} onClose={() => setAction(null)} onApplied={() => read.reload(true)} />
      )}
    </>
  );
}
