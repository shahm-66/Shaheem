import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { enableCrossTabSync } from '@/app/state';
import { useSimulationClock } from '@/shared/hooks/application';
import { Toaster } from '@/shared/components/toast';
import { ScrollToTop } from '@/app/ScrollToTop';
import { AppErrorBoundary } from '@/app/AppErrorBoundary';
import { LoginPage } from '@/features/auth/LoginPage';
import { DemoLoginPage } from '@/features/auth/DemoLoginPage';
import { RequireBackendAdmin } from '@/features/auth/RequireBackendAdmin';
import { HomeRedirect, RequireSession } from '@/features/auth/RequireSession';
import { LiveAdminLayout } from '@/features/admin/live/LiveAdminLayout';
import { LiveAdminDashboard } from '@/features/admin/live/LiveAdminDashboard';
import { LiveAdminSettingsPage } from '@/features/admin/live/LiveAdminSettingsPage';
import { LiveAdminNotFound } from '@/features/admin/live/LiveAdminNotFound';
import { LiveMerchantsPage } from '@/features/admin/live/merchants/LiveMerchantsPage';
import { AdminMerchantOrdersPage } from '@/features/admin/live/merchants/AdminMerchantOrdersPage';
import { LiveMerchantPricingPage } from '@/features/admin/live/merchants/LiveMerchantPricingPage';
import { LiveCaptainsPage } from '@/features/admin/live/captains/LiveCaptainsPage';
import { LiveCaptainWalletsPage } from '@/features/admin/live/wallets/LiveCaptainWalletsPage';
import { LiveDispatchPage } from '@/features/admin/live/dispatch/LiveDispatchPage';
import { DEMO_ADMIN, DEMO_LOGIN, REAL_LOGIN } from '@/app/routes';
import { AdminLayout } from '@/features/admin/AdminLayout';
import { DashboardPage } from '@/features/admin/dashboard/DashboardPage';
import { DispatchPage } from '@/features/admin/dispatch/DispatchPage';
import { LiveMapPage } from '@/features/admin/live-map/LiveMapPage';
import { OrdersPage } from '@/features/admin/OrdersPage';
import { DemoCaptainRegistrationsPage } from '@/features/admin/captain-registrations/DemoCaptainRegistrationsPage';
import { DemoExternalDeliveryPage } from '@/features/admin/external-delivery/DemoExternalDeliveryPage';
import { MerchantsPage } from '@/features/admin/MerchantsPage';
import { CaptainsPage } from '@/features/admin/captains/CaptainsPage';
import { CaptainRegistrationsPage } from '@/features/admin/captain-registrations/CaptainRegistrationsPage';
import { ServiceAreasPage } from '@/features/admin/service-areas/ServiceAreasPage';
import { MerchantPricingPage } from '@/features/admin/merchant-pricing/MerchantPricingPage';
import { MerchantPricingDetails } from '@/features/admin/merchant-pricing/MerchantPricingDetails';
import { WalletsPage } from '@/features/admin/WalletsPage';
import { AdminSettingsPage } from '@/features/admin/AdminSettingsPage';
import { MerchantPortal } from '@/features/merchant/MerchantPortal';
import { MerchantLayout } from '@/features/merchant/MerchantLayout';
import { MerchantSettingsPage } from '@/features/merchant/MerchantSettingsPage';
import { MerchantAreasPage } from '@/features/merchant/areas/MerchantAreasPage';
import { MerchantOrdersPage } from '@/features/merchant/orders/MerchantOrdersPage';
import { MerchantConnectPage } from '@/features/merchant/live/MerchantConnectPage';
import { LiveMerchantLayout } from '@/features/merchant/live/LiveMerchantLayout';
import { LiveMerchantHome } from '@/features/merchant/live/LiveMerchantHome';
import { LiveMerchantOrdersPage } from '@/features/merchant/live/LiveMerchantOrdersPage';
import { LiveMerchantAreasPage } from '@/features/merchant/live/LiveMerchantAreasPage';
import { LiveMerchantSettingsPage } from '@/features/merchant/live/LiveMerchantSettingsPage';
import { CaptainApp } from '@/features/captain/CaptainApp';

const ExternalDeliveryPage = lazy(() => import('@/features/admin/external-delivery/ExternalDeliveryPage'));

export function App() {
  useSimulationClock();
  useEffect(() => enableCrossTabSync(), []);

  return (
    <AppErrorBoundary>
    <BrowserRouter>
      <ScrollToTop />
      <AppRoutes />
      <Toaster />
    </BrowserRouter>
    </AppErrorBoundary>
  );
}

/**
 * Every route of the web app. Exported so tests can mount the real route table in a memory router
 * (real `/login` + `/admin`, the explicit demo under `/demo`, and the Merchant portal).
 */
export function AppRoutes() {
  return (
    <Routes>
      {/* Real entry (2026-12-07): `/login` signs an Admin in to the SHAHM API; `/admin` needs that
          session. The prototype's demo has its own explicit entry and routes under `/demo`. */}
      <Route path="/" element={<Navigate to={REAL_LOGIN} replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/admin"
        element={
          <RequireBackendAdmin>
            <LiveAdminLayout />
          </RequireBackendAdmin>
        }
      >
        <Route index element={<LiveAdminDashboard />} />
        <Route path="merchants" element={<LiveMerchantsPage />} />
        <Route path="merchants/:merchantId/orders" element={<AdminMerchantOrdersPage />} />
        <Route path="merchants/:merchantId/pricing" element={<LiveMerchantPricingPage />} />
        <Route path="dispatch" element={<LiveDispatchPage />} />
        <Route
          path="orders/external/new"
          element={<Suspense fallback={<p role="status" className="p-4">جارٍ تحميل معاينة التوصيل…</p>}><ExternalDeliveryPage /></Suspense>}
        />
        <Route path="captains" element={<LiveCaptainsPage />} />
        <Route path="captain-registrations" element={<CaptainRegistrationsPage />} />
        <Route path="wallets" element={<LiveCaptainWalletsPage />} />
        <Route path="settings" element={<LiveAdminSettingsPage />} />
        {/* Stale paths (e.g. old demo bookmarks): a notice, never an automatic move into the demo. */}
        <Route path="*" element={<LiveAdminNotFound />} />
      </Route>
      <Route path={DEMO_LOGIN} element={<DemoLoginPage />} />
      <Route path="/demo" element={<HomeRedirect />} />
      <Route
        path={DEMO_ADMIN}
        element={
          <RequireSession role="admin">
            <AdminLayout />
          </RequireSession>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="dispatch" element={<DispatchPage />} />
        <Route path="map" element={<LiveMapPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/external/new" element={<DemoExternalDeliveryPage />} />
        <Route path="captain-registrations" element={<DemoCaptainRegistrationsPage />} />
        <Route path="merchants" element={<MerchantsPage />} />
        <Route path="merchants/:merchantId/zones" element={<MerchantPricingDetails backTo={{ path: `${DEMO_ADMIN}/merchants`, label: 'التجار' }} />} />
        <Route path="captains" element={<CaptainsPage />} />
        <Route path="areas" element={<ServiceAreasPage />} />
        <Route path="pricing" element={<MerchantPricingPage />} />
        <Route path="pricing/:merchantId" element={<MerchantPricingDetails backTo={{ path: `${DEMO_ADMIN}/pricing`, label: 'أسعار التجار' }} />} />
        <Route path="wallets" element={<WalletsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
      </Route>
      {/* The real Merchant portal on the SHAHM API (Slice A): its own entry and session guard.
          The demo portal below (/merchant) is unchanged and never reaches the API. */}
      <Route path="/merchant/connect" element={<MerchantConnectPage />} />
      <Route path="/merchant/live" element={<LiveMerchantLayout />}>
        <Route index element={<LiveMerchantHome />} />
        <Route path="orders" element={<LiveMerchantOrdersPage />} />
        <Route path="areas" element={<LiveMerchantAreasPage />} />
        <Route path="settings" element={<LiveMerchantSettingsPage />} />
      </Route>
      <Route
        path="/merchant"
        element={
          <RequireSession role="merchant">
            <MerchantLayout />
          </RequireSession>
        }
      >
        <Route index element={<MerchantPortal />} />
        <Route path="orders" element={<MerchantOrdersPage />} />
        <Route path="areas" element={<MerchantAreasPage />} />
        <Route path="settings" element={<MerchantSettingsPage />} />
      </Route>
      <Route
        path="/captain"
        element={
          <RequireSession role="captain">
            <CaptainApp />
          </RequireSession>
        }
      />
      <Route path="*" element={<Navigate to={REAL_LOGIN} replace />} />
    </Routes>
  );
}
