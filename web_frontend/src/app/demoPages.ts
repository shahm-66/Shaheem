/**
 * Every demo-only screen, in one module so the build puts them in one lazily loaded chunk (stabilization 2026-12-15).
 * `App.tsx` imports this file only through `import()`; a real (`/login`, `/admin`, `/merchant/connect`,
 * `/merchant/live`) screen must never import it, statically or otherwise (tests/unit/architecture/demo-split.test.ts).
 */
export { DemoRuntime } from '@/app/DemoRuntime';
export { DemoLoginPage } from '@/features/auth/DemoLoginPage';
export { HomeRedirect, RequireSession } from '@/features/auth/RequireSession';
export { AdminLayout } from '@/features/admin/AdminLayout';
export { DashboardPage } from '@/features/admin/dashboard/DashboardPage';
export { DispatchPage } from '@/features/admin/dispatch/DispatchPage';
export { LiveMapPage } from '@/features/admin/live-map/LiveMapPage';
export { OrdersPage } from '@/features/admin/OrdersPage';
export { DemoCaptainRegistrationsPage } from '@/features/admin/captain-registrations/DemoCaptainRegistrationsPage';
export { DemoExternalDeliveryPage } from '@/features/admin/external-delivery/DemoExternalDeliveryPage';
export { MerchantsPage } from '@/features/admin/MerchantsPage';
export { CaptainsPage } from '@/features/admin/captains/CaptainsPage';
export { ServiceAreasPage } from '@/features/admin/service-areas/ServiceAreasPage';
export { MerchantPricingPage } from '@/features/admin/merchant-pricing/MerchantPricingPage';
export { MerchantPricingDetails } from '@/features/admin/merchant-pricing/MerchantPricingDetails';
export { WalletsPage } from '@/features/admin/WalletsPage';
export { AdminSettingsPage } from '@/features/admin/AdminSettingsPage';
export { MerchantPortal } from '@/features/merchant/MerchantPortal';
export { MerchantLayout } from '@/features/merchant/MerchantLayout';
export { MerchantSettingsPage } from '@/features/merchant/MerchantSettingsPage';
export { MerchantAreasPage } from '@/features/merchant/areas/MerchantAreasPage';
export { MerchantOrdersPage } from '@/features/merchant/orders/MerchantOrdersPage';
export { CaptainApp } from '@/features/captain/CaptainApp';
