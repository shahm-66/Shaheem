import { TABLE_PAGE_SIZE } from '@/application/tablePage';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView, CopyMode, CopyPlan, CopyReceipt } from '@/application/adminMerchants';
import { Badge, Button, Dialog, Field, SearchField, Toggle } from '@/shared/components/ui';
import { CopyPlanReview, COPY_MODE_LABEL } from './CopyPlanReview';
import { SEARCH_ONLY_MIN_LENGTH, useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { readFailureMessage, writeFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';
import { useWriteAttempt } from './useWriteAttempt';

const MODES: Array<[CopyMode, string]> = [
  ['fill_missing', 'تُضاف أسعار المناطق التي لا سعر لها عند هذا الفرع، وتبقى أسعاره الحالية كما هي.'],
  ['overwrite', 'تُضاف الأسعار الناقصة وتُستبدل أسعار هذا الفرع المختلفة وحالتها بأسعار المصدر. يتطلب تأكيداً منفصلاً.'],
];

/**
 * A server preview tied to the exact target, source and mode it was asked for. Only this is ever shown
 * or committed. The target is bound here because the plan version is a hash of price rows and mode
 * only: two targets with no prices can share a version, so the server cannot catch a swapped target.
 */
interface BoundPreview { targetId: string; targetName: string; sourceId: string; sourceName: string; mode: CopyMode; plan: CopyPlan }

/** The exact commit command, kept with its Idempotency-Key until the server's answer is known. */
interface CopyCommand { targetId: string; sourceId: string; mode: CopyMode; planVersion: string }

/**
 * «نسخ الأسعار من تاجر» on the real API (2026-12-08, approved review UI): choose a source branch and a
 * mode, preview, review the compact summary (and the row detail on demand), then confirm.
 *
 * - Finding the source is search-only: nothing is read until two characters (or Enter).
 * - A copy only writes prices: it never changes coverage and never removes a target-only price (D-A95).
 * - Every preview is bound to the source, target and mode it was requested for. A late answer for an
 *   earlier selection is dropped, and any selection change clears the preview and its confirmation.
 *   The commit sends the bound preview's target, source, mode and plan version, never the live selection.
 * - `preview_outdated` re-previews the same selection once and asks for a new confirmation.
 * - While a commit is running or its outcome is unknown, the inputs are frozen and «إعادة المحاولة»
 *   resends the identical command (target included) with the same key. Closing then tells the page to
 *   reload, since the copy may have been applied.
 * - The page can switch to another branch while this dialog stays mounted (same route, new
 *   `:merchantId`). A target change drops the preview, its approval and any pending command, ignores
 *   answers still on the way for the old target, and ends the dialog, so no review or retry for one
 *   branch is ever offered under another branch's name.
 * - Each dialog lifecycle has an identity (`lifecycle`), renewed on every target change and on unmount.
 *   An answer is acted on only if its lifecycle is still current and its bound target still matches,
 *   so a late answer from an earlier visit to the same branch (A → B → A) cannot touch a newer dialog.
 */
export function LiveCopyPricingDialog({ target, open, onClose, onCopied, onMaybeChanged }: {
  target: { merchantId: string; storeName: string };
  open: boolean;
  onClose: () => void;
  onCopied: (r: CopyReceipt) => void;
  /** Called when the dialog closes while a copy's outcome is unknown, so the page can reload honestly. */
  onMaybeChanged?: () => void;
}) {
  const backend = useBackend();
  const port = backend?.adminMerchants;
  const attempt = useWriteAttempt<CopyCommand>();
  const search = useSearchTerm({ minLength: SEARCH_ONLY_MIN_LENGTH });
  const term = open ? search.term : '';
  const [source, setSource] = useState<AdminMerchantView | null>(null);
  const [mode, setMode] = useState<CopyMode>('fill_missing');
  const [bound, setBound] = useState<BoundPreview | null>(null);
  const [approved, setApproved] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Increments on every preview request and selection change; an answer with an older number is dropped. */
  const previewSeq = useRef(0);
  /** The target this dialog currently serves; answers for any other target are ignored. */
  const targetRef = useRef(target.merchantId);
  /** Identity of the current dialog lifecycle; renewed on target change and unmount, so older answers are ignored. */
  const lifecycle = useRef(0);
  useEffect(() => () => { lifecycle.current += 1; }, []);

  const found = useAdminRead(async (signal) => {
    if (!term || !port) return { ok: true, value: [] as AdminMerchantView[] };
    const out = await port.directory({ q: term, page: 1, pageSize: TABLE_PAGE_SIZE }, signal);
    return out.ok ? { ok: true, value: out.value.items.filter((m) => m.merchantId !== target.merchantId) } : out;
  }, `${target.merchantId}:${term}`);
  const sources = term && found.state.status === 'ok' ? found.state.value : null;

  const frozen = committing || uncertain;

  /** Drops the shown preview, its confirmation and any preview still on the way. */
  const invalidate = () => {
    previewSeq.current += 1;
    setBound(null);
    setApproved(false);
    setPreviewing(false);
    setMessage(null);
  };

  const reset = () => {
    invalidate();
    search.set('');
    setSource(null);
    setMode('fill_missing');
    setUncertain(false);
    attempt.reset();
  };

  const close = () => {
    if (committing) return;
    const maybe = uncertain;
    reset();
    onClose();
    if (maybe) onMaybeChanged?.();
  };

  // A new target (same route, different branch) ends everything bound to the previous one.
  useEffect(() => {
    if (targetRef.current === target.merchantId) return;
    targetRef.current = target.merchantId;
    lifecycle.current += 1;
    setCommitting(false);
    reset();
    if (open) onClose();
    // Only a target change should run this; `reset`, `open` and `onClose` are read as they are then.
  }, [target.merchantId]);

  const choose = (next: { source?: AdminMerchantView; mode?: CopyMode }) => {
    if (frozen) return;
    invalidate();
    if (next.source) setSource(next.source);
    if (next.mode) setMode(next.mode);
  };

  /** Asks the server for a plan for exactly this source and mode; returns whether it is now shown. */
  const preview = async (to: { targetId: string; targetName: string }, from: { sourceId: string; sourceName: string }, copyMode: CopyMode): Promise<boolean> => {
    if (!port) return false;
    const seq = ++previewSeq.current;
    const life = lifecycle.current;
    setPreviewing(true);
    setBound(null);
    setApproved(false);
    const out = await port.previewCopy(to.targetId, from.sourceId, copyMode);
    if (seq !== previewSeq.current || life !== lifecycle.current || to.targetId !== targetRef.current) return false; // the selection, lifecycle or target changed meanwhile
    setPreviewing(false);
    if (out.ok) {
      setBound({ ...to, ...from, mode: copyMode, plan: out.value });
      return true;
    }
    if (out.failure.kind === 'session') void backend!.client.signOut();
    setMessage(writeFailureMessage(out.failure));
    return false;
  };

  const confirm = async () => {
    if (!bound || !port || committing || previewing || bound.targetId !== targetRef.current) return;
    const command: CopyCommand = { targetId: bound.targetId, sourceId: bound.sourceId, mode: bound.mode, planVersion: bound.plan.planVersion };
    const life = lifecycle.current;
    setCommitting(true);
    setMessage(null);
    const out = await attempt.run(command, (c, key) => port.commitCopy(c.targetId, c.sourceId, c.mode, c.planVersion, key));
    if (life !== lifecycle.current || command.targetId !== targetRef.current) return; // this dialog lifecycle has ended
    setCommitting(false);
    if (out.ok) {
      reset();
      onCopied(out.value);
      return;
    }
    setUncertain(attempt.unresolved() !== null);
    if (out.failure.kind === 'session') void backend!.client.signOut();
    if (out.failure.kind === 'preview_outdated') {
      if (await preview({ targetId: bound.targetId, targetName: bound.targetName }, { sourceId: bound.sourceId, sourceName: bound.sourceName }, bound.mode)) setMessage(writeFailureMessage(out.failure));
      return;
    }
    setMessage(writeFailureMessage(out.failure));
  };

  // Never show a review bound to another target, even for the one render before the target effect runs.
  const shown = bound && bound.targetId === target.merchantId ? bound : null;
  const plan = shown?.plan ?? null;
  const writes = plan ? plan.counts.new + plan.counts.update : 0;
  const needsApproval = plan?.mode === 'overwrite' && plan.counts.update > 0;

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={`نسخ الأسعار إلى ${target.storeName}`}
      description="تُنسخ الأسعار فقط. لا تتغير تغطية المناطق، ولا يُحذف أي سعر موجود عند هذا الفرع فقط."
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={committing}>{uncertain ? 'إغلاق وتحديث الجدول' : 'إلغاء'}</Button>
          {shown
            ? <Button variant={shown.mode === 'overwrite' ? 'danger' : 'primary'} loading={committing} disabled={writes === 0 || (needsApproval && !approved)} onClick={() => void confirm()}>
                {uncertain ? 'إعادة المحاولة' : 'تأكيد النسخ'}
              </Button>
            : <Button loading={previewing} disabled={!source || frozen} onClick={() => source && void preview({ targetId: target.merchantId, targetName: target.storeName }, { sourceId: source.merchantId, sourceName: source.storeName }, mode)}>معاينة</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {message && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {message}
          </p>
        )}
        {uncertain && <p className="text-xs text-ink-muted">المصدر والطريقة مثبّتان حتى تُعرف نتيجة هذا النسخ.</p>}
        <Field label="التاجر المصدر" required>
          <div className="space-y-2">
            <SearchField label="بحث عن التاجر المصدر" placeholder="ابحث باسم التاجر أو هاتفه" value={search.text} disabled={frozen} onChange={(e) => search.setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && search.text.trim()) { e.preventDefault(); search.submit(); } }} />
            {source && <p className="rounded-xl bg-secondary-50 px-3 py-2 text-sm text-secondary">المصدر المختار: <strong>{source.storeName}</strong></p>}
            {!term && !search.pending && <p className="text-sm text-ink-muted">اكتب حرفين على الأقل للبحث عن تاجر.</p>}
            {term && found.state.status === 'loading' && <p role="status" className="text-sm text-ink-muted">جارٍ البحث…</p>}
            {term && found.state.status === 'failed' && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
                {readFailureMessage(found.state.failure)}
                <Button variant="ghost" size="sm" onClick={() => found.reload()}>إعادة المحاولة</Button>
              </div>
            )}
            {sources && (
              <ul className="max-h-44 divide-y divide-cream-dark overflow-y-auto rounded-xl border border-cream-deep" aria-label="نتائج البحث">
                {sources.map((m) => (
                  <li key={m.merchantId}>
                    <button
                      type="button"
                      aria-pressed={source?.merchantId === m.merchantId}
                      disabled={frozen}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 disabled:cursor-not-allowed disabled:opacity-60 ${source?.merchantId === m.merchantId ? 'bg-secondary-50 font-bold' : ''}`}
                      onClick={() => choose({ source: m })}
                    >
                      <span className="min-w-0 truncate">{m.storeName}</span>
                      {!m.active && <Badge tone="danger">الطلبات موقوفة</Badge>}
                    </button>
                  </li>
                ))}
                {sources.length === 0 && <li className="px-3 py-3 text-sm text-ink-muted">لا توجد نتائج</li>}
              </ul>
            )}
          </div>
        </Field>
        <fieldset className="space-y-2" disabled={frozen}>
          <legend className="mb-1 text-sm font-bold">طريقة النسخ</legend>
          {MODES.map(([value, hint]) => (
            <label key={value} className="flex cursor-pointer items-start gap-2 rounded-xl border border-cream-deep p-3 text-sm has-[:checked]:border-secondary-400 has-[:disabled]:cursor-not-allowed">
              <input type="radio" name="copy-mode" value={value} checked={mode === value} onChange={() => choose({ mode: value })} className="mt-1" />
              <span><b>{COPY_MODE_LABEL[value]}</b><span className="block text-ink-muted">{hint}</span></span>
            </label>
          ))}
        </fieldset>
        {previewing && <p role="status" className="text-sm text-ink-muted">جارٍ تحضير المعاينة…</p>}
        {shown && (
          <div className="space-y-3">
            <CopyPlanReview plan={shown.plan} sourceName={shown.sourceName} targetName={shown.targetName} />
            {needsApproval && (
              <Toggle checked={approved} onChange={setApproved} disabled={frozen} label={`أؤكد استبدال ${shown.plan.counts.update} سعر حالي لهذا الفرع`} />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
