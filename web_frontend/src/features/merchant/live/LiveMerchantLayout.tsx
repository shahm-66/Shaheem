import { useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { Headphones, History, RotateCcw, Send, Settings, Tags } from 'lucide-react';
import { useBackend, useBackendMerchant, useBackendRestore } from '@/app/backend';
import type { MerchantAccountView } from '@/application/merchantPortal';
import { Logo } from '@/shared/components/Logo';
import { Button, Card, Dialog } from '@/shared/components/ui';
import { AppShell, type ShellNavItem } from '@/shared/components/layout/AppShell';
import { FullPageStatus } from '@/shared/components/layout/FullPageStatus';
import { SessionCheckUnavailable } from '@/shared/components/layout/SessionCheckUnavailable';
import { SupportContactsUnavailable } from '@/features/support/SupportContactsUnavailable';
import type { LiveMerchantContext } from './LiveMerchantContext';
import { merchantReadMessage } from './messages';
import { useMerchantRead } from './useMerchantRead';

function Identity({ account, compact }: { account: MerchantAccountView; compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Logo className={compact ? 'h-8 shrink-0' : 'h-11 shrink-0'} />
      <div className="min-w-0 border-s border-cream-deep ps-3">
        <p className="truncate font-extrabold text-ink" title={account.storeName}>{account.storeName}</p>
        <p className="truncate text-xs text-ink-muted">بوابة التاجر · خادم شهم</p>
      </div>
    </div>
  );
}

/**
 * The live Merchant shell (`/merchant/live/*`), guarded by the real Merchant session, not the demo
 * session. It restores the session from the HttpOnly cookie once, then reads the Merchant's own
 * account.
 * - Restore `unavailable` (outage, timeout, temporary gate): the portal stays closed and a retry is
 *   offered (2026-12-07).
 * - No Merchant session: go to `/merchant/connect`. When the
 * session ends (sign-out, refused refresh) the guard leaves, so nothing of the previous Merchant
 * stays on screen. No demo tools here.
 */
export function LiveMerchantLayout() {
  const backend = useBackend();
  const merchant = useBackendMerchant(backend);
  const restore = useBackendRestore(backend);

  if (!backend) return <Navigate to="/merchant/connect" replace />;
  if (merchant) return <SignedInShell key={merchant.userId} context={{ backend, merchant }} />;
  if (restore.state === 'checking') return <FullPageStatus>جارٍ التحقق من جلسة الخادم…</FullPageStatus>;
  if (restore.state === 'unavailable') return <SessionCheckUnavailable onRetry={restore.retry} signInPath="/merchant/connect" signInLabel="صفحة دخول التاجر" />;
  return <Navigate to="/merchant/connect" replace />;
}

function SignedInShell({ context }: { context: Omit<LiveMerchantContext, 'account'> }) {
  const { backend, merchant } = context;
  const { state, reload } = useMerchantRead(() => backend.merchant.account(), merchant.userId);
  const [supportOpen, setSupportOpen] = useState(false);

  if (state.status === 'loading') return <FullPageStatus>جارٍ تحميل بيانات المتجر…</FullPageStatus>;
  if (state.status === 'failed') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cream px-4">
        <Card className="w-full max-w-md space-y-4 p-5">
          <p role="alert" className="text-sm text-red-800">{merchantReadMessage(state.failure)}</p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
            <Button variant="ghost" onClick={() => void backend.client.signOut()}>تسجيل الخروج</Button>
          </div>
        </Card>
      </main>
    );
  }

  const account = state.value;
  const nav: ShellNavItem[] = [
    { to: '/merchant/live', label: 'طلب كابتن', icon: Send, end: true },
    { to: '/merchant/live/orders', label: 'الطلبات', icon: History },
    { to: '/merchant/live/areas', label: 'المناطق والأسعار', icon: Tags },
    { kind: 'action', label: 'دعم شهم', icon: Headphones, onSelect: () => setSupportOpen(true) },
    { to: '/merchant/live/settings', label: 'الإعدادات', icon: Settings },
  ];

  return (
    <AppShell brand={<Identity account={account} />} mobileBrand={<Identity account={account} compact />} nav={nav} navLabel="تنقل بوابة التاجر">
      <Outlet context={{ ...context, account } satisfies LiveMerchantContext} />
      <Dialog open={supportOpen} onClose={() => setSupportOpen(false)} title="تواصل مع شهم" description="قنوات الدعم الرسمية">
        {/* No verified live support source yet: never the prototype's contacts (2026-12-08). */}
        <SupportContactsUnavailable />
      </Dialog>
    </AppShell>
  );
}
