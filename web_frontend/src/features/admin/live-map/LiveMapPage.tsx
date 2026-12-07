import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPinOff, RefreshCw } from 'lucide-react';
import type { BackendWiring } from '@/app/backend';
import {
  LIVE_MAP_REFRESH_MS,
  liveMapCaptains,
  locationsFailureMessage,
  type CaptainLocationsPort,
  type LocationsFailure,
  type ServerCaptainPosition,
} from '@/application/captainLocations';
import { Badge, Button, Card, EmptyState, PageHeader, SearchField, StatCard } from '@/shared/components/ui';
import { useNow } from '@/shared/hooks/application';
import { formatRelative } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { BackendAdminGate } from '../backend/BackendAdminGate';
import { LiveCaptainsMap } from './LiveCaptainsMap';

/**
 * «الخريطة الحية» (owner, 2026-12-06): Available Captains without an active order, at the real
 * positions the Captain app reports to the server. No simulated or seeded positions; a stale
 * position is listed with its last update, never pinned as current. Server-only, behind the gate.
 */
export function LiveMapPage() {
  return (
    <>
      <PageHeader title="الخريطة الحية" description="الكباتن المتاحون بلا طلب نشط، بمواقعهم كما يرسلها تطبيق الكابتن إلى الخادم كل 60 ثانية." />
      <BackendAdminGate purpose="الخريطة الحية">{(backend) => <LiveMapForBackend backend={backend} />}</BackendAdminGate>
    </>
  );
}

function LiveMapForBackend({ backend }: { backend: BackendWiring }) {
  if (!backend.locations) {
    return <Card><EmptyState icon={<MapPinOff className="h-6 w-6" />} title="تتبع الكباتن غير مربوط" description={locationsFailureMessage({ kind: 'not_available' })} /></Card>;
  }
  return <LiveMap port={backend.locations} />;
}

type SnapshotState = { status: 'loading' } | { status: 'ready'; rows: ServerCaptainPosition[]; at: number } | { status: 'failed'; failure: LocationsFailure };

function useSnapshot(port: CaptainLocationsPort) {
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const live = useRef(true);
  const reload = useCallback(async () => {
    const out = await port.snapshot();
    if (!live.current) return;
    setState(out.ok ? { status: 'ready', rows: out.value, at: Date.now() } : { status: 'failed', failure: out.failure });
  }, [port]);
  useEffect(() => {
    live.current = true;
    void reload();
    const timer = window.setInterval(() => void reload(), LIVE_MAP_REFRESH_MS);
    return () => { live.current = false; window.clearInterval(timer); };
  }, [reload]);
  return { state, reload };
}

function LiveMap({ port }: { port: CaptainLocationsPort }) {
  const now = useNow(15_000);
  const { state, reload } = useSnapshot(port);
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const captains = useMemo(() => (state.status === 'ready' ? liveMapCaptains(state.rows, now) : []), [state, now]);
  const needle = q.trim();
  const listed = captains.filter((c) => !needle || c.fullName.includes(needle));
  const fresh = captains.filter((c) => !c.stale).length;

  if (state.status === 'failed') {
    return (
      <Card>
        <EmptyState icon={<MapPinOff className="h-6 w-6" />} title="لا تُعرض مواقع" description={locationsFailureMessage(state.failure)} />
        <div className="flex justify-center pb-5"><Button variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>إعادة المحاولة</Button></div>
      </Card>
    );
  }

  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="على الخريطة" value={fresh} hint="متاح بلا طلب، آخر تحديث خلال 90 ثانية" tone="secondary" />
        <StatCard label="موقع متأخر" value={captains.length - fresh} hint="متاح، لكن لم يصل موقعه منذ أكثر من 90 ثانية" tone={captains.length - fresh ? 'warning' : 'neutral'} />
        <StatCard label="آخر قراءة من الخادم" value={state.status === 'ready' ? formatRelative(state.at, now) : '…'} hint="تتحدّث كل دقيقة" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <LiveCaptainsMap captains={captains} selectedId={selectedId} onSelect={setSelectedId} />
        <div className="space-y-3">
          <Card className="flex items-end gap-2 p-4">
            <SearchField label="بحث عن كابتن" className="flex-1" placeholder="ابحث باسم الكابتن" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()} aria-label="تحديث المواقع من الخادم">تحديث</Button>
          </Card>
          <Card className="max-h-[48vh] overflow-y-auto">
            {state.status === 'loading' ? (
              <p role="status" className="p-6 text-center text-sm text-ink-muted">جارٍ تحميل المواقع من الخادم…</p>
            ) : listed.length === 0 ? (
              <p className="p-6 text-center text-sm text-ink-muted">لا يوجد كباتن متاحون بلا طلب الآن.</p>
            ) : (
              <ul className="divide-y divide-cream-dark">
                {listed.map((c) => (
                  <li key={c.captainUserId}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(c.captainUserId)}
                      className={cn('w-full space-y-1 px-4 py-3 text-start hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary-300', selectedId === c.captainUserId && 'bg-primary-50')}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-bold">{c.fullName}</span>
                        {c.stale ? <Badge tone="warning">موقع متأخر</Badge> : <Badge tone="success" dot>متاح</Badge>}
                      </span>
                      <span className="block text-xs text-ink-muted">آخر تحديث {formatRelative(c.receivedAtMs, now)}{c.stale ? ' — لا يظهر على الخريطة' : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
