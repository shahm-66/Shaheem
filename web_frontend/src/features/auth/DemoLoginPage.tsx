import { useCallback } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { DEMO_PASSWORD_NOTE } from '@/domain/account';
import { homePathFor } from '@/app/session';
import { useAppStore } from '@/app/state';
import { REAL_LOGIN } from '@/app/routes';
import { useValidSession } from './RequireSession';
import { LoginLayout } from './components/LoginLayout';
import { BrandShowcase } from './components/BrandShowcase';
import { LoginHeader } from './components/LoginHeader';
import { LoginForm } from './components/LoginForm';
import { DemoAccountsPanel } from './components/DemoAccountsPanel';
import { DemoSupportContacts } from './components/DemoSupportContacts';
import { BrandBackground } from './backgrounds/BrandBackground';
import { BackgroundPreviewBar } from './backgrounds/BackgroundPreviewBar';
import { useBackgroundPreview } from './backgrounds/useBackgroundPreview';
import { useDemoSignIn } from './hooks/useDemoSignIn';

/** Short pause that stands in for a network round-trip so the demo's loading state is visible. */
const DEMO_DELAY_MS = 350;

/**
 * The explicit demo entry (`/demo/login`, 2026-12-07): the prototype's local accounts and the
 * presenter panel. It never reaches the SHAHM API and its session only opens the demo routes
 * (`/demo/admin`, the demo Merchant portal and the Captain simulator), never the real `/admin`.
 */
export function DemoLoginPage() {
  const session = useValidSession();
  const bg = useBackgroundPreview();
  const signInWith = useDemoSignIn();
  // A genuine configured demo account only; never an invented one (CR v1.3 §2.2).
  const demoUsername = useAppStore((s) => s.merchants[0]?.username);
  const submit = useCallback(
    (username: string, password: string) =>
      new Promise<string | null>((resolve) =>
        window.setTimeout(() => {
          const result = signInWith(username, password);
          resolve(result.ok ? null : result.error);
        }, DEMO_DELAY_MS),
      ),
    [signInWith],
  );
  if (session) return <Navigate to={homePathFor(session)} replace />;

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
          <p className="-mt-2 mb-5 rounded-xl bg-sand-light/60 px-3 py-2 text-sm font-medium text-sand-ink">
            نسخة العرض التجريبية: الحسابات والبيانات محلية في هذا المتصفح ولا تصل إلى خادم شهم. <span className="mt-1 block text-xs font-normal">{DEMO_PASSWORD_NOTE}</span>
          </p>
          <LoginForm onSubmit={submit} usernamePlaceholder={demoUsername ?? ''} supportContacts={<DemoSupportContacts />} />
          <DemoAccountsPanel />
          <p className="mt-6 text-center text-sm text-ink-muted">
            <Link to={REAL_LOGIN} className="font-bold text-primary hover:underline">العودة إلى تسجيل الدخول</Link>
          </p>
        </div>
      }
    />
  );
}
