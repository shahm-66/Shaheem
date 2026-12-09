import { useState } from 'react';
import { LogOut, UserCog } from 'lucide-react';
import { useBackend, useBackendAdmin } from '@/app/backend';
import { Button, ConfirmDialog, PageHeader, SettingsRow, SettingsSection } from '@/shared/components/ui';
import { markAdminSignOut } from '@/features/auth/backendSignIn';
import { LiveCommissionSettingsSection } from './LiveCommissionSettingsSection';

/**
 * Real Admin settings (`/admin/settings`, 2026-12-07): the signed-in account as the server reports
 * it, read-only, and sign-out. Sign-out asks first, then revokes the server session
 * (`POST /auth/logout`); the guard then returns to `/login`. «إعدادات العمولة» is read-only until the
 * server provides the setting (`LiveCommissionSettingsSection`, 2026-12-09). Operating settings stay
 * in the demo until the API provides them.
 */
export function LiveAdminSettingsPage() {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);
  const [confirming, setConfirming] = useState(false);
  if (!backend || !admin) return null; // The guard redirects before this renders.

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="الإعدادات" description="حسابك في خادم شهم." />
      <div className="space-y-6">
        <SettingsSection title="الحساب" icon={<UserCog className="h-5 w-5" />}>
          <SettingsRow label="الاسم" readOnly>{admin.fullName}</SettingsRow>
          <SettingsRow label="اسم المستخدم" readOnly>
            <span dir="ltr">{admin.username}</span>
          </SettingsRow>
          <SettingsRow label="الدور" readOnly>مدير النظام</SettingsRow>
        </SettingsSection>

        <LiveCommissionSettingsSection />

        <SettingsSection title="تسجيل الخروج" icon={<LogOut className="h-5 w-5" />}>
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-muted">ينهي جلستك في خادم شهم على هذا المتصفح، وتعود إلى صفحة تسجيل الدخول.</p>
            <Button variant="danger" icon={<LogOut className="h-4 w-4" />} onClick={() => setConfirming(true)} className="min-h-11 w-full sm:w-auto">
              تسجيل الخروج
            </Button>
          </div>
        </SettingsSection>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          markAdminSignOut();
          await backend.client.signOut();
          return true;
        }}
        title="تأكيد تسجيل الخروج"
        confirmLabel="تسجيل الخروج"
        variant="danger"
      >
        <p className="text-sm text-ink-soft">ستحتاج إلى إدخال اسم المستخدم وكلمة المرور مرة أخرى للدخول.</p>
      </ConfirmDialog>
    </div>
  );
}
