import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PackagePlus, Store, UserCheck } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { useNow } from '@/shared/hooks/application';
import { operationalKpis, platformKpis } from '@/application/dashboard';
import { PageHeader } from '@/shared/components/ui';
import { OperationalKpiSection, PlatformKpiSection } from './OverviewSection';
import { LatestOrdersTable } from './LatestOrdersTable';
import { RevenueCard } from './RevenueCard';
import { DEMO_ADMIN } from '@/app/routes';

const LINK_PRIMARY = 'inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300';
const LINK_OUTLINE = 'inline-flex h-10 items-center gap-2 rounded-xl border border-cream-deep bg-white px-4 text-sm font-bold hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300';

/**
 * «نظرة عامة»: composition only. Quick actions sit in the page header; public broadcasting is
 * switched from the header pill beside the notifications. Every number comes from
 * application/dashboard.ts over the shared store: SHAHM revenue → KPIs → accounts → latest orders.
 */
export function DashboardPage() {
  const now = useNow(5000);
  const orders = useAppStore((s) => s.orders);
  const merchantCount = useAppStore((s) => s.merchants.length);
  const captainCount = useAppStore((s) => s.captains.length);

  const overview = useMemo(
    () => ({ ops: operationalKpis(orders, now), platform: platformKpis({ merchantCount, captainCount }) }),
    [orders, merchantCount, captainCount, now],
  );

  return (
    <div className="min-w-0 space-y-8">
      <PageHeader
        title="نظرة عامة"
        description="ملخص العمليات وحالة التوصيل، محسوب من البيانات المُدخلة في النظام."
        actions={
          <>
            {/* Omar's quick actions (≤ ee52226), demo routes only (demo parity, D-A115). */}
            <Link to={`${DEMO_ADMIN}/orders/external/new`} className={LINK_PRIMARY}>
              <PackagePlus className="h-4 w-4" aria-hidden /> طلب كابتن خارجي
            </Link>
            <Link to={`${DEMO_ADMIN}/merchants?new=1`} className={LINK_OUTLINE}>
              <Store className="h-4 w-4" aria-hidden /> إضافة تاجر
            </Link>
            <Link to={`${DEMO_ADMIN}/captain-registrations`} className={LINK_OUTLINE}>
              <UserCheck className="h-4 w-4" aria-hidden /> طلبات تسجيل الكباتن
            </Link>
            {/* D-A111 (Omar's 2026-12-08 owner spec, adopted 2026-12-09): no «توزيع يدوي» quick action; the Distribution Center stays in the sidebar. */}
          </>
        }
      />

      <RevenueCard now={now} />
      <OperationalKpiSection kpis={overview.ops} />
      <PlatformKpiSection kpis={overview.platform} />
      <LatestOrdersTable now={now} />
    </div>
  );
}
