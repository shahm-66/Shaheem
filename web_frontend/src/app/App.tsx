import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { enableCrossTabSync } from '@/app/state';
import { useSimulationClock } from '@/shared/hooks/application';
import { Toaster } from '@/shared/components/toast';
import { ScrollToTop } from '@/app/ScrollToTop';
import { AppErrorBoundary } from '@/app/AppErrorBoundary';
import { LoginPage } from '@/features/auth/LoginPage';
import { HomeRedirect, RequireSession } from '@/features/auth/RequireSession';
import { AdminLayout } from '@/features/admin/AdminLayout';
import { DashboardPage } from '@/features/admin/dashboard/DashboardPage';
import { DispatchPage } from '@/features/admin/dispatch/DispatchPage';
import { LiveMapPage } from '@/features/admin/live-map/LiveMapPage';
import { OrdersPage } from '@/features/admin/OrdersPage';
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

export function App() {
  useSimulationClock();
  useEffect(() => enableCrossTabSync(), []);

  return (
    <AppErrorBoundary>
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/admin"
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
          <Route path="merchants" element={<MerchantsPage />} />
          <Route path="merchants/:merchantId/zones" element={<MerchantPricingDetails backTo={{ path: '/admin/merchants', label: 'التجار' }} />} />
          <Route path="captains" element={<CaptainsPage />} />
          <Route path="captain-registrations" element={<CaptainRegistrationsPage />} />
          <Route path="areas" element={<ServiceAreasPage />} />
          <Route path="pricing" element={<MerchantPricingPage />} />
          <Route path="pricing/:merchantId" element={<MerchantPricingDetails backTo={{ path: '/admin/pricing', label: 'أسعار التجار' }} />} />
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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
    </AppErrorBoundary>
  );
}
