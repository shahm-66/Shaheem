import { useCallback } from 'react';
import { getAppData, useAppStore } from '@/app/state';
import { isGovernorateId } from '@/domain/governorates';
import { planAreaBundle, type BundleDraft, type BundlePlan } from '@/application/areaBundle';
import { reportResult } from '@/shared/components/toast';
import { AreaBundleDialogView, type BundleCommitOutcome, type BundleReviewOutcome } from './AreaBundleDialogView';

/**
 * The demo container of «إضافة حزمة مناطق» (D-A100): plans with the local `planAreaBundle` on every keystroke and
 * writes with the demo store's `createAreaBundle`, all synchronously. The dialog itself is the shared
 * `AreaBundleDialogView`; the live page uses it with the server's preview and commit instead.
 */
export function AreaBundleDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (governorateId: string) => void }) {
  const areas = useAppStore((s) => s.areas);
  const createAreaBundle = useAppStore((s) => s.createAreaBundle);
  const livePlan = useCallback((draft: BundleDraft) => planAreaBundle(areas, draft, isGovernorateId), [areas]);

  const review = (draft: BundleDraft): BundleReviewOutcome => ({ kind: 'plan', plan: livePlan(draft) });

  const commit = (draft: BundleDraft, plan: BundlePlan): BundleCommitOutcome => {
    const result = createAreaBundle(draft, plan.fingerprint);
    if (result.ok) {
      reportResult(result, `أُنشئت ${result.value.createdRoots} منطقة و${result.value.createdChildren} تفرع، واستُخدم ${result.value.reused} سجل موجود`);
      return { kind: 'created' };
    }
    // Show the refreshed summary computed from the current catalogue; the Admin confirms again.
    if (result.code === 'plan_changed') return { kind: 'changed', plan: planAreaBundle(getAppData().areas, draft, isGovernorateId) };
    reportResult(result);
    return { kind: 'failed' };
  };

  return <AreaBundleDialogView open={open} onClose={onClose} onCreated={onCreated} review={review} commit={commit} livePlan={livePlan} />;
}
