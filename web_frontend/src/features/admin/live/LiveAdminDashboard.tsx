import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudOff, Plus, RefreshCw, UserCheck } from 'lucide-react';
import { useBackend, type BackendWiring } from '@/app/backend';
import type { ReviewFailure } from '@/application/captainRegistrations';
import { DEMO_LOGIN, REAL_ADMIN } from '@/app/routes';
import { Button, Card, CardHeader, PageHeader, StatCard } from '@/shared/components/ui';
import { failureMessage } from '../captain-registrations/messages';

/** The server returns at most this many pending rows (`MaxListRows` in the registration list endpoint). */
export const PENDING_LIST_CAP = 200;

/** Sections of the demo Admin area that this area does not offer yet. Named so the Admin knows they exist. */
const NOT_CONNECTED = [
  'الطلبات ومركز التوزيع والخريطة الحية',
  'أرباح شهم',
  'مؤشرات الأداء وأحدث الطلبات',
  'إدارة المحافظات والمناطق',
  'تعديل بيانات الكباتن وإيقاف حساباتهم',
];

type PendingState = { phase: 'loading' } | { phase: 'ok'; count: number } | { phase: 'error'; failure: ReviewFailure };

/**
 * Pending Captain registrations from `GET /admin/captain-registration-requests?status=pending`, the only
 * dashboard figure the API provides today. A refused session ends the backend session, so the
 * guard returns the Admin to `/login`.
 */
function usePendingRegistrations(backend: BackendWiring) {
  const [state, setState] = useState<PendingState>({ phase: 'loading' });
  const load = useCallback(async () => {
    setState({ phase: 'loading' });
    const out = await backend.registrations.listPending();
    if (out.ok) return setState({ phase: 'ok', count: out.value.length });
    if (out.failure.kind === 'session') return void backend.client.signOut();
    setState({ phase: 'error', failure: out.failure });
  }, [backend]);
  useEffect(() => {
    void load();
  }, [load]);
  return { state, reload: load };
}

/**
 * The real Admin home (`/admin`, 2026-12-07). It keeps the dashboard's structure (header, stat
 * card, sections) but shows only values read from the SHAHM API. Sections without an API say so
 * plainly and show no number; the demo figures stay in the demo dashboard (`/demo/admin`).
 */
export function LiveAdminDashboard() {
  const backend = useBackend();
  if (!backend) return null; // The guard never renders this without a backend.
  return <Dashboard backend={backend} />;
}

function Dashboard({ backend }: { backend: BackendWiring }) {
  const { state, reload } = usePendingRegistrations(backend);
  const registrationsPath = `${REAL_ADMIN}/captain-registrations`;

  const pendingValue =
    state.phase === 'loading' ? '…' : state.phase === 'error' ? '—' : state.count >= PENDING_LIST_CAP ? `${PENDING_LIST_CAP}+` : state.count;

  return (
    <>
      <PageHeader
        title="لوحة التحكم"
        description="بيانات حية من خادم شهم. تظهر هنا الأقسام المرتبطة بالخادم فقط."
        actions={(
          <>
          <Link to={`${REAL_ADMIN}/orders/external/new`} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <Plus className="h-4 w-4" aria-hidden /> طلب كابتن خارجي
          </Link>
          {/* Omar's quick action (≤ ee52226): «طلبات تسجيل الكباتن» beside the external request. */}
          <Link to={registrationsPath} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-cream-deep bg-white px-4 text-sm font-bold hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <UserCheck className="h-4 w-4" aria-hidden /> طلبات تسجيل الكباتن
          </Link>
          </>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Link
          to={registrationsPath}
          className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
          aria-label={`طلبات تسجيل الكباتن بانتظار المراجعة: ${pendingValue}`}
        >
          <StatCard
            label="طلبات تسجيل بانتظار المراجعة"
            value={<span aria-busy={state.phase === 'loading' || undefined}>{pendingValue}</span>}
            icon={<UserCheck className="h-5 w-5" />}
            tone={state.phase === 'ok' && state.count > 0 ? 'warning' : 'neutral'}
            hint="افتح القائمة للموافقة أو الرفض"
          />
        </Link>
      </div>
      {state.phase === 'error' && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          <span className="flex-1">تعذّر تحميل عدد طلبات التسجيل. {failureMessage(state.failure)}</span>
          <Button variant="outline" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>إعادة المحاولة</Button>
        </div>
      )}

      <Card className="mt-6">
        <CardHeader title="أقسام لم تُربط بالخادم بعد" />
        <div className="px-5 py-4">
          <p className="flex items-start gap-2 text-sm text-ink-soft">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
            البيانات الحية غير متاحة لهذه الأقسام حتى يوفّرها الخادم، لذلك لا تُعرض لها أرقام هنا.
          </p>
          <ul className="mt-3 list-disc space-y-1 ps-6 text-sm text-ink-muted">
            {NOT_CONNECTED.map((s) => <li key={s}>{s}</li>)}
          </ul>
          <p className="mt-4 text-sm text-ink-muted">
            لعرض هذه الأقسام ببيانات تجريبية محلية استخدم{' '}
            <Link to={DEMO_LOGIN} className="font-bold text-primary hover:underline">النسخة التجريبية</Link>.
          </p>
        </div>
      </Card>
    </>
  );
}
