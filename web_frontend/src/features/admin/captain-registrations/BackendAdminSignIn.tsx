import { useRef, useState, type FormEvent } from 'react';
import { LogIn, ServerCog } from 'lucide-react';
import type { BackendWiring } from '@/app/backend';
import { Button, Card, Field, Input, PasswordField } from '@/shared/components/ui';
import { signInFailureMessage } from './messages';

/**
 * Sign-in to the real SHAHM API with an Admin account (D-A103). The prototype's demo session is
 * client-side only, so the server-authorized review needs its own session: the access token stays
 * in memory and the refresh cookie is HttpOnly. The password is never kept after the request.
 */
export function BackendAdminSignIn({ backend }: { backend: BackendWiring }) {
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
    const out = await backend.client.signIn(username.trim(), password);
    setBusy(false);
    if (out.ok) return; // the page switches to the queue through the session listener
    setPassword('');
    setFailure(signInFailureMessage(out.failure));
    passwordRef.current?.focus();
  };

  return (
    <Card className="mx-auto max-w-md p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="rounded-xl bg-cream p-2 text-sand-ink"><ServerCog className="h-5 w-5" aria-hidden /></span>
        <div>
          <h2 className="font-bold text-ink">الدخول إلى خادم شهم</h2>
          <p className="mt-0.5 text-sm text-ink-muted">طلبات التسجيل محفوظة في الخادم. ادخل بحساب مدير في الخادم لمراجعتها.</p>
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
