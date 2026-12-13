import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { reportResult } from '@/shared/components/toast';
import { DEMO_PASSWORD_NOTE, PASSWORD_HINT } from '@/domain/account';
import { Button, Field, Input, PasswordField, PhoneField } from '@/shared/components/ui';

const EMPTY = { fullName: '', phone: '', username: '', password: '' };

/**
 * Presenter stand-in for the Captain app's registration (D-A103 demo, D-A115): sends one request to
 * the demo «طلبات تسجيل الكباتن» queue. It creates no Captain; the Admin decides there.
 */
export function DemoRegistrationSection() {
  const submit = useAppStore((s) => s.submitCaptainRegistration);
  const [form, setForm] = useState(EMPTY);
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (reportResult(submit(form), 'أُرسل طلب التسجيل إلى «طلبات تسجيل الكباتن»')) setForm(EMPTY);
  };
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card">
      <h3 className="font-bold">طلب تسجيل كابتن</h3>
      <p className="text-xs text-ink-muted">يحاكي التسجيل من تطبيق الكابتن. يظهر الطلب في «طلبات تسجيل الكباتن» بانتظار قرار الإدارة.</p>
      <form className="grid gap-3" aria-label="طلب تسجيل كابتن تجريبي" onSubmit={send}>
        <Field label="الاسم الكامل"><Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field label="رقم الهاتف"><PhoneField value={form.phone} onChange={(phone) => setForm({ ...form, phone })} /></Field>
        <Field label="اسم المستخدم"><Input dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
        <Field label="كلمة المرور" hint={`${PASSWORD_HINT} لا تستخدم كلمة مرور حقيقية. ${DEMO_PASSWORD_NOTE}`}><PasswordField autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <Button type="submit" variant="outline" icon={<UserPlus className="h-4 w-4" />}>إرسال طلب التسجيل</Button>
      </form>
    </section>
  );
}
