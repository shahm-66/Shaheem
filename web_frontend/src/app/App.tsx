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
import { ExternalDeliveryPage } from '@/features/admin/external-delivery/ExternalDeliveryPage';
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
          <Route path="orders/external/new" element={<ExternalDeliveryPage />} />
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
        {/* No Captain web portal (owner, 2026-12-06): Captains use the SHAHM Captain app. Old /captain links fall to the catch-all. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
    </AppErrorBoundary>
  );
}
