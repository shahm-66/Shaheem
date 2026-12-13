import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminCaptainDetailView } from '@/application/adminCaptains';
import { Button } from '@/shared/components/ui';
import { useAdminRead } from '../merchants/useAdminRead';
import { captainReadMessage } from './messages';

/** A failed read with its reason and a retry, used in the drawer and the dialogs. */
export function ReadProblem({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
      {text}
      <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
    </p>
  );
}

/**
 * Reads the Captain fresh from the server before an edit dialog shows its form, so a form never starts
 * from an old table row. Mount it with `key={captainId}`; answers for a closed dialog are dropped.
 */
export function CaptainDetailGate({ captainId, children }: { captainId: string; children: (captain: AdminCaptainDetailView) => ReactNode }) {
  const port = useBackend()!.adminCaptains;
  const { state, reload } = useAdminRead(() => port.detail(captainId), captainId);
  if (state.status === 'loading') return <p role="status" className="py-6 text-center text-sm text-ink-muted">جارٍ تحميل بيانات الكابتن…</p>;
  if (state.status === 'failed') return <ReadProblem text={captainReadMessage(state.failure)} onRetry={() => reload()} />;
  return <>{children(state.value)}</>;
}
