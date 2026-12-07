import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { LogIn, ServerCog, Store } from 'lucide-react';
import { useBackend, useBackendMerchant } from '@/app/backend';
import { Logo } from '@/shared/components/Logo';
import { Button, Card, Field, Input, PasswordField } from '@/shared/components/ui';
import { merchantSignInMessage } from './messages';

/**
 * The real Merchant entry (`/merchant/connect`): signs in to the SHAHM API as `merchant_web`.
 * Separate from the demo login (`/login`) and the demo portal (`/merchant`), which never reach the
 * API. The access token stays in memory and the refresh cookie is HttpOnly; the password is never
 * kept after the request. Unconfigured API → an explanation, never demo data.
 */
export function MerchantConnectPage() {
  const backend = useBackend();
  const merchant = useBackendMerchant(backend);
  const [restoring, setRestoring] = useState(!!backend && !merchant);

  // A reload loses the in-memory token: try the HttpOnly refresh cookie once before asking.
  useEffect(() => {
    if (!backend || backend.client.currentMerchant()) return setRestoring(false);
    let live = true;
    setRestoring(true);
    void backend.client.restore().finally(() => live && setRestoring(false));
    return () => { live = false; };
  }, [backend]);

  if (merchant) return <Navigate to="/merchant/live" replace />;

  return (
    <main className="flex min-h-screen items-center justify-center bg-cream px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center"><Logo className="h-16" /></div>
        {!backend ? (
          <Card className="p-5">
            <h1 className="font-bold text-ink">بوابة التاجر على خادم شهم</h1>
            <p className="mt-2 text-sm text-ink-muted">
              الاتصال بخادم شهم غير مُعدّ في هذه النسخة (<span dir="ltr">VITE_SHAHM_API_BASE_URL</span>). لا تعرض هذه الصفحة بيانات تجريبية.
            </p>
          </Card>
        ) : restoring ? (
          <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ التحقق من جلسة الخادم…</p></Card>
        ) : (
          <MerchantSignInCard />
        )}
        <p className="text-center text-sm text-ink-muted">
          <Link to="/login" className="font-bold text-primary hover:underline">صفحة الدخول التجريبية</Link>
        </p>
      </div>
    </main>
  );
}

function MerchantSignInCard() {
  const backend = useBackend()!;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next = { username: username.trim() ? undefined : 'اسم المستخدم مطلوب', password: password ? undefined : 'كلمة المرور مطلوبة' };
    setErrors(next);
    if (next.username) return usernameRef.current?.focus();
    if (next.password) return passwordRef.current?.focus();
    setBusy(true);
    setFailure(null);
    const out = await backend.client.signIn(username.trim(), password, 'merchant');
    setBusy(false);
    if (out.ok) return; // the page moves to the portal through the session listener
    setPassword('');
    setFailure(merchantSignInMessage(out.failure));
    passwordRef.current?.focus();
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="rounded-xl bg-cream p-2 text-sand-ink"><Store className="h-5 w-5" aria-hidden /></span>
        <div>
          <h1 className="font-bold text-ink">دخول التاجر إلى خادم شهم</h1>
          <p className="mt-0.5 flex items-center gap-1 text-sm text-ink-muted">
            <ServerCog className="h-3.5 w-3.5 shrink-0" aria-hidden /> ادخل بحساب المتجر الذي أنشأه فريق شهم.
          </p>
        </div>
      </div>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="اسم المستخدم" required error={errors.username}>
          <Input ref={usernameRef} dir="ltr" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={!!errors.username} className="rtl:text-right" />
        </Field>
        <Field label="كلمة المرور" required error={errors.password}>
          <PasswordField ref={passwordRef} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
        </Field>
        <p role="alert" className="min-h-5 text-sm text-red-700">{failure}</p>
        <Button type="submit" className="w-full" loading={busy} icon={<LogIn className="h-4 w-4" />}>تسجيل الدخول</Button>
      </form>
    </Card>
  );
}
