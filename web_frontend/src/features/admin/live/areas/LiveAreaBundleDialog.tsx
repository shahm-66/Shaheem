import type { AdminCataloguePort, BundleRequest } from '@/application/adminCatalogue';
import { bundlePlanFromPreview, bundleRequestOf, governorateOnlyPlan } from '@/application/adminCatalogue';
import type { BundleDraft, BundlePlan } from '@/application/areaBundle';
import { toast } from '@/shared/components/toast';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import type { GovernorateChoice } from '../../service-areas/GovernorateSelect';
import { AreaBundleDialogView, type BundleCommitOutcome, type BundleReviewOutcome } from '../../service-areas/AreaBundleDialogView';
import { areaWriteMessage, bundleCreatedMessage } from './messages';

/**
 * The live container of «إضافة حزمة مناطق» (D-A100): the shared dialog with the server as the only planner.
 * «إنشاء» asks `POST /admin/areas/bundles/preview` (writes nothing) and shows its errors on the cards; the review is
 * the server's plan. «تأكيد الإنشاء» sends the same draft with the preview's catalogue version and one
 * `Idempotency-Key`; the server writes all-or-nothing or refuses a changed catalogue, which shows the refreshed
 * plan. An unknown outcome keeps the review open, and the next confirm sends the same key and body.
 */
export function LiveAreaBundleDialog({
  port,
  open,
  governorates,
  governorateName,
  onClose,
  onCreated,
}: {
  port: AdminCataloguePort;
  open: boolean;
  governorates: readonly GovernorateChoice[];
  governorateName: (governorateId: string) => string;
  onClose: () => void;
  onCreated: (governorateId: string) => void;
}) {
  const attempt = useWriteAttempt<{ request: BundleRequest; version: string }>();

  const preview = async (draft: BundleDraft): Promise<BundleReviewOutcome> => {
    const out = await port.previewBundle(bundleRequestOf(draft));
    // The preview carries the badge status and the names in its messages: nothing else is read (Codex review).
    if (out.ok) return { kind: 'plan', plan: bundlePlanFromPreview(out.value, draft) };
    if (out.failure.kind === 'invalid' && out.failure.fields.governorateId) return { kind: 'plan', plan: governorateOnlyPlan(draft) };
    toast.error(areaWriteMessage(out.failure, false));
    return { kind: 'failed', message: '' };
  };

  const commit = async (draft: BundleDraft, plan: BundlePlan): Promise<BundleCommitOutcome> => {
    const body = { request: bundleRequestOf(draft), version: plan.fingerprint };
    const out = await attempt.run(body, (b, key) => port.commitBundle(b.request, b.version, key));
    if (out.ok) {
      attempt.reset();
      toast.success(bundleCreatedMessage(out.value.newAreas, out.value.newSubdivisions, out.value.reused));
      return { kind: 'created' };
    }
    const kind = out.failure.kind;
    if (kind === 'preview_outdated' || kind === 'invalid' || kind === 'name_conflict') {
      // The catalogue changed since the review: show the server's refreshed plan; the Admin confirms again.
      attempt.reset();
      const again = await preview(draft);
      return again.kind === 'plan' ? { kind: 'changed', plan: again.plan } : { kind: 'failed' };
    }
    toast.error(areaWriteMessage(out.failure, false));
    const unknown = kind === 'network' || kind === 'unavailable' || kind === 'unexpected' || kind === 'in_progress';
    if (!unknown) attempt.reset();
    return { kind: 'failed', stayInReview: unknown };
  };

  return (
    <AreaBundleDialogView
      open={open}
      onClose={() => { attempt.reset(); onClose(); }}
      onCreated={onCreated}
      review={preview}
      commit={commit}
      governorates={governorates}
      governorateName={governorateName}
    />
  );
}
