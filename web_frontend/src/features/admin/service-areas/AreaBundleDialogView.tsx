import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { BundleDraft, BundleDraftNode, BundleDraftRoot, BundlePlan } from '@/application/areaBundle';
import { Button, ConfirmDialog, Dialog, Field } from '@/shared/components/ui';
import { GovernorateSelect, type GovernorateChoice } from './GovernorateSelect';
import { AreaBundleCard } from './AreaBundleCard';
import { AreaBundleReview } from './AreaBundleReview';

let seq = 0;
const key = () => `n${++seq}`;
const emptyNode = (): BundleDraftNode => ({ key: key(), name: '', aliases: '', notes: '' });
const emptyRoot = (): BundleDraftRoot => ({ ...emptyNode(), children: [] });
const emptyDraft = (): BundleDraft => ({ governorateId: '', roots: [emptyRoot()] });
const isDirty = (d: BundleDraft) =>
  !!d.governorateId || d.roots.some((r) => [r.name, r.aliases, r.notes].some((v) => v.trim()) || r.children.some((c) => c.name.trim()));

type NodePatch = Partial<Pick<BundleDraftNode, 'name' | 'aliases' | 'notes'>>;

/** The answer to «إنشاء»: the plan to review (or whose errors to show), or why no plan could be made. */
export type BundleReviewOutcome = { kind: 'plan'; plan: BundlePlan } | { kind: 'failed'; message: string };

/**
 * The answer to «تأكيد الإنشاء». `changed`: the catalogue changed since the review; the refreshed plan is shown and
 * the Admin confirms again. `failed` with `stayInReview`: the outcome is not known, so the review stays open and
 * the same confirm can be sent again.
 */
export type BundleCommitOutcome =
  | { kind: 'created' }
  | { kind: 'changed'; plan: BundlePlan }
  | { kind: 'failed'; stayInReview?: boolean };

/** A value now (the demo store) or later (the SHAHM API). */
type Maybe<T> = T | Promise<T>;
const settle = <T,>(value: Maybe<T>, then: (v: T) => void) => (value instanceof Promise ? void value.then(then) : then(value));

/**
 * «إضافة حزمة مناطق» (owner 2026-12-02, D-A100; replaces the textarea import): one Governorate,
 * repeated area cards with nested subdivisions. «إنشاء» only validates and opens «مراجعة حزمة
 * المناطق» — nothing is written until «تأكيد الإنشاء», which re-plans and writes all-or-nothing.
 * If the catalogue changed since the review, the refreshed summary is shown instead of writing.
 * Closing with an unsaved draft asks before discarding it.
 *
 * The review is bound to the draft it was made from (Codex review, 2026-12-14): «إنشاء» takes an immutable snapshot,
 * an edit or a close makes a preview still on its way obsolete (its answer is ignored), and «تأكيد الإنشاء» commits
 * that snapshot, never the form as it is now. Confirming needs a review made for the current draft.
 *
 * Presentation and draft state only; the planning is the container's. The demo passes `livePlan` (the local
 * planner, re-run on every keystroke) and answers synchronously; the live page passes no `livePlan`, asks the
 * server on «إنشاء» and shows the server's errors on the cards until the draft changes. The container shows the
 * toasts.
 */
export function AreaBundleDialogView({
  open,
  onClose,
  onCreated,
  review: requestReview,
  commit,
  livePlan,
  governorates,
  governorateName,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (governorateId: string) => void;
  review: (draft: BundleDraft) => Maybe<BundleReviewOutcome>;
  commit: (draft: BundleDraft, plan: BundlePlan) => Maybe<BundleCommitOutcome>;
  livePlan?: (draft: BundleDraft) => BundlePlan;
  governorates?: readonly GovernorateChoice[];
  /** The governorate's name in the review; the demo default reads the static list. */
  governorateName?: (governorateId: string) => string;
}) {
  const [draft, setDraft] = useState<BundleDraft>(emptyDraft);
  const [showErrors, setShowErrors] = useState(false);
  const [review, setReview] = useState<BundlePlan | null>(null);
  // The exact draft the displayed review was made from. Confirming always sends this snapshot, never the live form.
  const [reviewed, setReviewed] = useState<BundleDraft | null>(null);
  const [checked, setChecked] = useState<BundlePlan | null>(null);
  const [changedNotice, setChangedNotice] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pending, setPending] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  /** True while a confirm is on its way: the dialog cannot be closed or confirmed again. */
  const committing = useRef(false);
  /** The number of the preview request whose answer may still be shown; any other answer is obsolete. */
  const previewing = useRef<number | null>(null);
  const requests = useRef(0);
  const local = useMemo(() => livePlan?.(draft) ?? null, [livePlan, draft]);

  /** Makes any preview on its way obsolete: its answer will be ignored. */
  const dropPreview = () => {
    previewing.current = null;
    setReviewing(false);
  };
  // A server plan describes the draft it was made for: any edit makes it stale, and a preview still on its way for
  // the previous draft can no longer be shown or confirmed.
  useEffect(() => {
    setChecked(null);
    dropPreview();
  }, [draft]);
  // A closed dialog takes no late answer: a reopened one starts clean.
  useEffect(() => {
    if (!open) dropPreview();
  }, [open]);
  const plan = local ?? checked;
  const nothingNew = !!plan && plan.newRoots + plan.newChildren === 0;

  const reset = () => { setDraft(emptyDraft()); setShowErrors(false); setReview(null); setReviewed(null); setChecked(null); setChangedNotice(false); dropPreview(); };
  const finish = () => { reset(); onClose(); };
  const requestClose = () => { if (committing.current) return; if (isDirty(draft)) setConfirmDiscard(true); else finish(); };

  const setRoot = (rootKey: string, f: (r: BundleDraftRoot) => BundleDraftRoot) =>
    setDraft((d) => ({ ...d, roots: d.roots.map((r) => (r.key === rootKey ? f(r) : r)) }));
  const patchRoot = (rootKey: string, patch: NodePatch) => setRoot(rootKey, (r) => ({ ...r, ...patch }));
  const patchChild = (rootKey: string, childKey: string, patch: NodePatch) =>
    setRoot(rootKey, (r) => ({ ...r, children: r.children.map((c) => (c.key === childKey ? { ...c, ...patch } : c)) }));

  const openReview = () => {
    if (previewing.current !== null || committing.current) return;
    setShowErrors(true);
    // An immutable copy: later edits to the form cannot change what this preview describes.
    const snapshot: BundleDraft = structuredClone(draft);
    const mine = ++requests.current;
    previewing.current = mine;
    setReviewing(true);
    settle(requestReview(snapshot), (out) => {
      // Obsolete: the draft changed, the dialog closed, or a newer preview was asked for.
      if (previewing.current !== mine) return;
      previewing.current = null;
      setReviewing(false);
      if (out.kind === 'failed') return;
      const next = out.plan;
      if (!livePlan) setChecked(next);
      if (next.errors > 0 || next.newRoots + next.newChildren === 0) return;
      setChangedNotice(false);
      setReview(next);
      setReviewed(snapshot);
    });
  };

  const confirm = () => {
    if (!review || !reviewed || committing.current) return;
    committing.current = true;
    setPending(true);
    const snapshot = reviewed;
    settle(commit(snapshot, review), (out) => {
      committing.current = false;
      setPending(false);
      if (out.kind === 'created') {
        finish();
        onCreated(snapshot.governorateId);
        return;
      }
      if (out.kind === 'changed') {
        // The refreshed summary for the same snapshot, from the current catalogue; the Admin confirms again.
        setReview(out.plan);
        setChangedNotice(true);
        return;
      }
      if (!out.stayInReview) { setReview(null); setReviewed(null); }
    });
  };

  const footer = review ? (
    <>
      <Button variant="outline" onClick={() => { setReview(null); setReviewed(null); }} disabled={pending}>رجوع للتعديل</Button>
      <Button onClick={confirm} loading={pending} disabled={review.errors > 0 || review.newRoots + review.newChildren === 0}>تأكيد الإنشاء</Button>
    </>
  ) : (
    <>
      <Button variant="outline" onClick={requestClose}>إلغاء</Button>
      <Button onClick={openReview} loading={reviewing}>إنشاء</Button>
    </>
  );

  return (
    <>
      <Dialog
        open={open}
        onClose={review ? () => { if (!pending) { setReview(null); setReviewed(null); } } : requestClose}
        size="lg"
        title={review ? 'مراجعة حزمة المناطق' : 'إضافة حزمة مناطق'}
        description={review ? 'لن يُكتب شيء قبل «تأكيد الإنشاء».' : 'محافظة واحدة، ومناطق يتفرع منها ما تحتاجه. الأسماء الموجودة تُستخدم ولا تتكرر.'}
        footer={footer}
      >
        {review ? (
          <div className="space-y-3">
            {changedNotice && (
              <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                تغيّرت المناطق المحفوظة منذ المراجعة. هذا هو الملخص المحدّث؛ راجعه ثم أكّد مجدداً.
              </p>
            )}
            <AreaBundleReview plan={review} governorate={governorateName?.(review.governorateId)} />
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="المحافظة" required htmlFor="bundle-gov" error={showErrors ? plan?.governorateError ?? null : null}>
              <GovernorateSelect id="bundle-gov" options={governorates} value={draft.governorateId} onChange={(e) => setDraft((d) => ({ ...d, governorateId: e.target.value }))} aria-invalid={showErrors && !!plan?.governorateError} />
            </Field>
            {draft.roots.map((r, i) => (
              <AreaBundleCard
                key={r.key}
                index={i}
                root={r}
                plan={plan?.roots.find((p) => p.key === r.key)}
                showErrors={showErrors}
                canRemove={draft.roots.length > 1}
                onChange={(patch) => patchRoot(r.key, patch)}
                onRemove={() => setDraft((d) => ({ ...d, roots: d.roots.filter((x) => x.key !== r.key) }))}
                onAddChild={() => setRoot(r.key, (x) => ({ ...x, children: [...x.children, emptyNode()] }))}
                onChangeChild={(childKey, patch) => patchChild(r.key, childKey, patch)}
                onRemoveChild={(childKey) => setRoot(r.key, (x) => ({ ...x, children: x.children.filter((c) => c.key !== childKey) }))}
              />
            ))}
            <Button variant="secondary" size="lg" className="w-full" icon={<Plus className="h-5 w-5" />} onClick={() => setDraft((d) => ({ ...d, roots: [...d.roots, emptyRoot()] }))}>
              إضافة منطقة جديدة
            </Button>
            {showErrors && plan && (plan.errors > 0 || nothingNew) && (
              <p role="alert" className="text-sm text-red-700">
                {plan.errors > 0 ? `صحّح ${plan.errors} من الأخطاء قبل المتابعة.` : 'كل ما في الحزمة موجود مسبقاً — لا يوجد ما يُنشأ.'}
              </p>
            )}
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={finish}
        title="تجاهل الحزمة؟"
        description="لم تُنشأ المناطق التي أدخلتها بعد. إغلاق النافذة يحذف المسودة."
        confirmLabel="تجاهل المسودة"
        cancelLabel="متابعة التعديل"
        variant="danger"
      />
    </>
  );
}
