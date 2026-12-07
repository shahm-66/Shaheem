import { useState } from 'react';
import { MinusCircle, PlusCircle, RefreshCw, Wallet } from 'lucide-react';
import type { BackendWiring } from '@/app/backend';
import { walletFailureMessage, type CaptainWalletPort, type CaptainWalletRow, type WalletOperationKind } from '@/application/captainWallets';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Card, CardHeader, DataTable, EmptyState, IconAction, PageHeader, RowActions } from '@/shared/components/ui';
import { cn } from '@/shared/lib/cn';
import { BackendAdminGate } from './backend/BackendAdminGate';
import { WalletOperationDialog } from './wallets/WalletOperationDialog';
import { useCaptainWallets } from './wallets/useCaptainWallets';

const HEADERS = ['الكابتن', 'اسم المستخدم', 'الحساب', 'الرصيد'];
const LEGEND = [
  { icon: <PlusCircle />, label: 'شحن المحفظة', description: 'إضافة رصيد بعد التحقق من استلام المبلغ خارج النظام (5 د.أ كحد أقصى للعملية).' },
  { icon: <MinusCircle />, label: 'خصم من المحفظة', description: 'تعديل إداري يخصم من الرصيد ولا يتجاوزه. ليس من أرباح شهم.' },
];

/**
 * «محافظ الكباتن» (owner, 2026-12-06): balances, recharges and debits come **only** from the SHAHM
 * server — no money is computed or moved in the browser. Behind `BackendAdminGate` (real Admin
 * session); every call is authorized again by the server.
 */
export function WalletsPage() {
  return (
    <>
      <PageHeader title="محافظ الكباتن" description="أرصدة المحافظ من خادم شهم. الشحن والخصم يُنفَّذان على الخادم ويُسجَّلان في سجل الحركات." />
      <BackendAdminGate purpose="صفحة المحافظ">{(backend) => <WalletTable backend={backend} />}</BackendAdminGate>
    </>
  );
}

function WalletTable({ backend }: { backend: BackendWiring }) {
  if (!backend.wallets) {
    return <Card><EmptyState icon={<Wallet className="h-6 w-6" />} title="خدمة المحافظ غير مربوطة" description="بانتظار ربط عمليات المحفظة في الخادم." /></Card>;
  }
  return <ConnectedWalletTable port={backend.wallets} />;
}

function ConnectedWalletTable({ port }: { port: CaptainWalletPort }) {
  const { state, reload, applied } = useCaptainWallets(port);
  const [action, setAction] = useState<{ row: CaptainWalletRow; kind: WalletOperationKind } | null>(null);

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="الأرصدة"
        actions={<Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>تحديث</Button>}
      />
      {state.status === 'loading' ? (
        <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل الأرصدة من الخادم…</p>
      ) : state.status === 'failed' ? (
        <EmptyState icon={<Wallet className="h-6 w-6" />} title="تعذّر تحميل الأرصدة" description={walletFailureMessage(state.failure)} />
      ) : state.rows.length === 0 ? (
        <EmptyState icon={<Wallet className="h-6 w-6" />} title="لا يوجد كباتن على الخادم بعد" />
      ) : (
        <DataTable headers={HEADERS} actionsLegend={LEGEND} legendTitle="شرح إجراءات المحفظة" minWidth={620}>
          {state.rows.map((r) => (
            <tr key={r.captainUserId}>
              <td className="whitespace-nowrap px-4 py-3 font-bold">{r.fullName}</td>
              <td className="whitespace-nowrap px-4 py-3 text-ink-soft"><span dir="ltr">{r.username}</span></td>
              <td className="px-4 py-3">{r.isActive ? <Badge tone="success">مفعّل</Badge> : <Badge tone="danger">موقوف</Badge>}</td>
              <td className={cn('whitespace-nowrap px-4 py-3 text-base font-extrabold', r.balanceFils < 0 && 'text-red-700')}>{formatMoney(r.balanceFils)}</td>
              <RowActions>
                <IconAction icon={<PlusCircle />} label={`شحن المحفظة — ${r.fullName}`} tone="secondary" onClick={() => setAction({ row: r, kind: 'recharge' })} />
                <IconAction
                  icon={<MinusCircle />}
                  label={`خصم من المحفظة — ${r.fullName}`}
                  tone="danger"
                  onClick={() => setAction({ row: r, kind: 'debit' })}
                  disabled={r.balanceFils <= 0}
                  disabledReason="لا يوجد رصيد للخصم"
                />
              </RowActions>
            </tr>
          ))}
        </DataTable>
      )}
      {action && (
        <WalletOperationDialog port={port} row={action.row} kind={action.kind} onClose={() => setAction(null)} onApplied={applied} />
      )}
    </Card>
  );
}
