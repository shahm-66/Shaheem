import { RotateCcw, Users } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { formatExactFils } from '@/domain/money';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader } from '@/shared/components/ui';
import { readFailureMessage } from '../merchants/messages';
import { useAdminRead } from '../merchants/useAdminRead';

const HEADERS = ['الكابتن', 'اسم المستخدم', 'الرصيد', 'شرط الرصيد', 'الحساب'];

/**
 * Live Captain wallets (`/admin/wallets`, D-A109, 2026-12-09), read from `GET /admin/captains`.
 * Read only: recharge and debit controls stay off until the Finance write slice is verified on an
 * isolated API and in Swagger. Each balance is the server's exact signed fils text shown with three
 * decimals (legacy values beyond the JavaScript safe range included; an unreadable one shows
 * «غير متاح» on its row only). The badge is the server's balance check `walletAllowsNewWork`
 * (above −1.000 JOD): one wallet criterion — it neither assigns work nor activates an account.
 * The page computes neither and never shows a cap, a hold or demo money. «تحديث» re-reads the server.
 */
export function LiveCaptainWalletsPage() {
  const port = useBackend()!.adminCaptainWallets;
  const read = useAdminRead(() => port.list(), 'captain-wallets');
  const rows = read.state.status === 'ok' ? read.state.value : null;

  return (
    <>
      <PageHeader
        title="محافظ الكباتن"
        description="الأرصدة كما يسجّلها خادم شهم بالدينار الأردني (ثلاث خانات عشرية). يمكن أن يكون الرصيد سالباً. شرط الرصيد يتحقق عندما يكون الرصيد أعلى من سالب 1.000 د.أ، وهو شرط واحد من شروط استلام الطلبات الجديدة: لا يُسند طلبات ولا يفعّل حساباً. شحن المحفظة والخصم غير متاحين في هذه الشاشة بعد."
        actions={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload(true)} disabled={read.state.status === 'loading'}>تحديث</Button>}
      />
      <Card>
        {read.state.status === 'loading' && <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل المحافظ…</p>}
        {read.state.status === 'failed' && (
          <EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل المحافظ" description={readFailureMessage(read.state.failure)}
            action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload()}>إعادة المحاولة</Button>} />
        )}
        {rows && rows.length === 0 && <EmptyState icon={<Users className="h-6 w-6" />} title="لا يوجد كباتن بعد" />}
        {rows && rows.length > 0 && (
          <DataTable headers={HEADERS} minWidth={720}>
            {rows.map((c) => (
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
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </>
  );
}
