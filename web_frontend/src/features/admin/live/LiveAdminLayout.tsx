import { Outlet } from 'react-router-dom';
import { LayoutDashboard, Settings, Store, UserCheck, Wallet } from 'lucide-react';
import { useBackend, useBackendAdmin } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { Logo } from '@/shared/components/Logo';
import { AppShell, type ShellNavItem } from '@/shared/components/layout/AppShell';

const NAV: ShellNavItem[] = [
  { to: REAL_ADMIN, label: 'لوحة التحكم', icon: LayoutDashboard, end: true },
  { to: `${REAL_ADMIN}/merchants`, label: 'التجار', icon: Store },
  { to: `${REAL_ADMIN}/captain-registrations`, label: 'طلبات تسجيل الكباتن', icon: UserCheck },
  { to: `${REAL_ADMIN}/wallets`, label: 'محافظ الكباتن', icon: Wallet },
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
