import { Outlet } from 'react-router-dom';
import { LayoutDashboard, PackagePlus, Send, Settings, Shapes, Store, UserCheck, UserRound, Users, Wallet } from 'lucide-react';
import { useBackend, useBackendAdmin } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { Logo } from '@/shared/components/Logo';
import { AppShell, type ShellNavItem } from '@/shared/components/layout/AppShell';

const NAV: ShellNavItem[] = [
  { to: REAL_ADMIN, label: 'لوحة التحكم', icon: LayoutDashboard, end: true },
  { to: `${REAL_ADMIN}/merchants`, label: 'التجار', icon: Store },
  // Slice C1 (D-A117), review fix 2026-12-12: the shared dispatch queue and private offers on the API.
  { to: `${REAL_ADMIN}/dispatch`, label: 'مركز التوزيع', icon: Send },
  // Omar's «طلب كابتن خارجي» entry (2026-12-09): opens the review-only external delivery screen (live route only).
  { to: `${REAL_ADMIN}/orders/external/new`, label: 'طلب كابتن خارجي', icon: PackagePlus },
  // D-A112 (Omar's `ba0687e` group, option A, 2026-12-09): one collapsible «الكباتن» group holding
  // the live Captain list, registration review, and wallets.
  {
    kind: 'group',
    label: 'الكباتن',
    icon: Users,
    children: [
      { to: `${REAL_ADMIN}/captains`, label: 'قائمة الكباتن', icon: UserRound },
      { to: `${REAL_ADMIN}/captain-registrations`, label: 'طلبات تسجيل الكباتن', icon: UserCheck },
      { to: `${REAL_ADMIN}/wallets`, label: 'محافظ الكباتن', icon: Wallet },
    ],
  },
  // D-A125 (2026-12-14): Delivery Areas on the Catalogue API, after the Captains group as in the demo.
  { to: `${REAL_ADMIN}/areas`, label: 'مناطق التوصيل', icon: Shapes },
  { to: `${REAL_ADMIN}/settings`, label: 'الإعدادات', icon: Settings },
];

/**
 * The real Admin shell (`/admin/*`, 2026-12-07), shown only behind `RequireBackendAdmin`. Its
 * navigation lists only screens connected to the SHAHM API; the prototype's demo tools, broadcast
 * switch and alerts belong to the demo shell (`/demo/admin`) and never appear here. The footer
 * names the signed-in Admin from the server session.
 */
export function LiveAdminLayout() {
  const admin = useBackendAdmin(useBackend());
  return (
    <AppShell
      brand={<div className="flex justify-center"><Logo className="h-14" /></div>}
      mobileBrand={<Logo className="h-9" />}
      nav={NAV}
      navLabel="التنقل الرئيسي للإدارة"
      sidebarFooter={admin ? <span>مدير النظام · <span dir="ltr">{admin.username}</span></span> : 'مدير النظام'}
    >
      <Outlet />
    </AppShell>
  );
}
