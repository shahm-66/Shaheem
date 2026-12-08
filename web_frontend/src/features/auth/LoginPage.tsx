import { useCallback } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Info, MonitorPlay, PlugZap, Store } from 'lucide-react';
import { useBackend, useBackendAdmin, useBackendMerchant, useBackendRestore } from '@/app/backend';
import { DEMO_LOGIN, MERCHANT_CONNECT, REAL_ADMIN } from '@/app/routes';
import { LoginLayout } from './components/LoginLayout';
import { BrandShowcase } from './components/BrandShowcase';
import { LoginHeader } from './components/LoginHeader';
import { LoginForm } from './components/LoginForm';
import { BrandBackground } from './backgrounds/BrandBackground';
import { BackgroundPreviewBar } from './backgrounds/BackgroundPreviewBar';
import { useBackgroundPreview } from './backgrounds/useBackgroundPreview';
import { API_NOT_CONFIGURED, SESSION_EXPIRED, adminSignInMessage, clearAdminSignOut } from './backendSignIn';
import type { LoginRedirectState } from './RequireBackendAdmin';

const SIGNED_OUT = 'تم تسجيل خروجك.';

/** Only a path inside the real Admin area may be a return target (no open redirect). */
const returnPath = (state: LoginRedirectState | null) =>
  state?.from && (state.from === REAL_ADMIN || state.from.startsWith(`${REAL_ADMIN}/`)) ? state.from : REAL_ADMIN;

/**
 * The main login page (`/login`, 2026-12-07). Its form signs an Admin in to the SHAHM API
 * (`POST /api/v1/auth/login`, `clientType: "admin_web"`) through the one backend session
 * coordinator; the access token stays in memory and the refresh credential in its HttpOnly cookie.
 * Success goes to `/admin` (or the Admin deep link that sent the user here). It never starts the
 * prototype's demo session: the demo has its own explicit entry at `/demo/login`. Merchants have
 * their own entry at `/merchant/connect`; Captains sign in in the mobile app.
 */
export function LoginPage() {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);
  const merchant = useBackendMerchant(backend);
  const bg = useBackgroundPreview();
  const location = useLocation();
  const state = (location.state as LoginRedirectState | null) ?? null;
  // The guard says the session just ended: there is no cookie session to restore. An unavailable
  // restore here only means "no automatic redirect": the form stays usable and reports any outage.
  const restoring = useBackendRestore(backend, !state?.ended).state === 'checking';

  const submit = useCallback(
    async (username: string, password: string): Promise<string | null> => {
      if (!backend) return API_NOT_CONFIGURED;
      const out = await backend.client.signIn(username.trim(), password, 'admin');
      if (!out.ok) return adminSignInMessage(out.failure);
      clearAdminSignOut();
      return null; // The Admin session re-renders this page, which redirects.
    },
    [backend],
  );

  if (admin) return <Navigate to={returnPath(state)} replace />;

  const notice = state?.ended === 'expired' ? SESSION_EXPIRED : state?.ended === 'signed_out' ? SIGNED_OUT : null;

  return (
    <LoginLayout
      showcase={
        <BrandShowcase
          background={<BrandBackground variant={bg.variant} />}
          overlay={bg.showSelector && <BackgroundPreviewBar value={bg.variant} onChange={bg.setVariant} />}
        />
      }
      form={
        <div className="w-full max-w-[400px] motion-safe:animate-rise motion-safe:[animation-delay:80ms]">
          <LoginHeader />
          {!backend ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-3 text-sm font-medium text-amber-900">
              <PlugZap className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {API_NOT_CONFIGURED}
            </p>
          ) : restoring ? (
            <p role="status" className="py-10 text-center text-sm text-ink-muted">جارٍ التحقق من جلسة الخادم…</p>
          ) : (
            <>
              {notice && (
                <p role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-cream-dark px-3 py-2 text-sm font-medium text-ink-soft">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {notice}
                </p>
              )}
              {merchant && (
                <p role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-cream-dark px-3 py-2 text-sm font-medium text-ink-soft">
                  <Store className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    أنت متصل حالياً بحساب تاجر.{' '}
                    <Link to="/merchant/live" className="font-bold text-primary hover:underline">متابعة إلى بوابة التاجر</Link>
                    {' '}أو سجّل الدخول بحساب مدير.
                  </span>
                </p>
              )}
              <LoginForm onSubmit={submit} />
            </>
          )}
          <nav aria-label="مداخل أخرى" className="mt-8 space-y-2 border-t border-cream-deep pt-5">
            <Link
              to={MERCHANT_CONNECT}
              className="flex items-center gap-2 rounded-xl border border-cream-deep bg-white px-4 py-3 text-sm font-bold text-ink transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
            >
              <Store className="h-4 w-4 text-primary" aria-hidden />
              <span className="flex-1">دخول التجار</span>
            </Link>
            <Link
              to={DEMO_LOGIN}
              className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
            >
              <MonitorPlay className="h-4 w-4" aria-hidden />
              <span className="flex-1">النسخة التجريبية (بيانات محلية)</span>
            </Link>
          </nav>
        </div>
      }
    />
  );
}
