import { useEffect, useState, type ReactNode } from 'react';
import { LogOut, PlugZap, ServerCog } from 'lucide-react';
import { useBackend, useBackendAdmin, type BackendAdmin, type BackendWiring } from '@/app/backend';
import { Button, Card, ConfirmDialog, EmptyState } from '@/shared/components/ui';
import { BackendAdminSignIn } from '../captain-registrations/BackendAdminSignIn';

/**
 * Gate for Admin screens that run only against the SHAHM server (no demo data): API not configured →
 * explanation; checking the saved session → loading; no backend Admin session → the shared
 * `BackendAdminSignIn`; otherwise the session bar and the screen. Same states as the Captain
 * registration review; kept separate so that screen's file is not edited (owned by another task).
 */
export function BackendAdminGate({ purpose, children }: { purpose: string; children: (backend: BackendWiring, admin: BackendAdmin) => ReactNode }) {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);
  const [restoring, setRestoring] = useState(!!backend && !admin);

  // A page reload loses the in-memory token: try the HttpOnly refresh cookie once.
  useEffect(() => {
    if (!backend || backend.client.currentAdmin()) return setRestoring(false);
    let live = true;
    setRestoring(true);
    void backend.client.restore().finally(() => live && setRestoring(false));
    return () => { live = false; };
  }, [backend]);

  if (!backend) {
    return (
      <Card>
        <EmptyState
          icon={<PlugZap className="h-6 w-6" />}
          title="الربط بخادم شهم غير مهيأ"
          description={`${purpose} تعمل مع خادم شهم فقط، ولا تُعرض هنا بيانات تجريبية. عيّن VITE_SHAHM_API_BASE_URL عند تشغيل لوحة الإدارة.`}
        />
      </Card>
    );
  }
  if (restoring) return <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ التحقق من جلسة الخادم…</p></Card>;
  if (!admin) return <BackendAdminSignIn backend={backend} />;
  return (
    <>
      <BackendSessionBar backend={backend} admin={admin} />
      {children(backend, admin)}
    </>
  );
}

function BackendSessionBar({ backend, admin }: { backend: BackendWiring; admin: BackendAdmin }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-deep bg-white px-4 py-2.5 text-sm">
      <p className="flex items-center gap-2 text-ink-soft">
        <ServerCog className="h-4 w-4 text-sand-ink" aria-hidden />
        متصل بخادم شهم باسم <span dir="ltr" className="font-bold text-ink">{admin.username}</span>
      </p>
      <Button variant="ghost" size="sm" icon={<LogOut className="h-4 w-4" />} onClick={() => setConfirming(true)}>
        الخروج من الخادم
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => { await backend.client.signOut(); }}
        title="الخروج من خادم شهم؟"
        description="تنتهي جلسة الإدارة على الخادم فقط؛ تبقى في لوحة العرض."
        confirmLabel="الخروج"
      />
    </div>
  );
}
