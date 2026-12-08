import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminMerchantView, CopyMode, CopyPlan, CopyReceipt } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Dialog, Field, SearchField, Toggle } from '@/shared/components/ui';
import { readFailureMessage, writeFailureMessage } from './messages';
import { useWriteAttempt } from './useWriteAttempt';

const MODES: Array<[CopyMode, string, string]> = [
  ['fill_missing', 'إكمال الناقص فقط', 'تُضاف أسعار المناطق التي لا سعر لها عند هذا الفرع، وتبقى أسعاره الحالية كما هي.'],
  ['overwrite', 'استبدال الأسعار المختلفة', 'تُستبدل أسعار هذا الفرع المختلفة بأسعار المصدر. يتطلب تأكيداً منفصلاً.'],
];

const CHANGE_LABEL: Record<CopyPlan['rows'][number]['change'], [string, 'success' | 'warning' | 'neutral']> = {
  new: ['جديد', 'success'],
  update: ['سيُستبدل', 'warning'],
  same: ['مطابق', 'neutral'],
  kept: ['يبقى كما هو', 'neutral'],
};

/**
 * «نسخ الأسعار من تاجر» on the real API (2026-12-08): choose a source branch, a mode, preview, then
 * confirm with the preview's plan version. A copy only writes prices: it never covers an area and never
 * removes a price the source does not have (D-A95). If prices changed since the preview, the server
 * refuses (`preview_outdated`) and the dialog shows the refreshed preview instead of writing.
 */
export function LiveCopyPricingDialog({ target, open, onClose, onCopied }: { target: { merchantId: string; storeName: string }; open: boolean; onClose: () => void; onCopied: (r: CopyReceipt) => void }) {
  const backend = useBackend();
  const port = backend?.adminMerchants;
  const attempt = useWriteAttempt<{ sourceId: string; mode: CopyMode; planVersion: string }>();
  const [search, setSearch] = useState('');
  const [sources, setSources] = useState<AdminMerchantView[] | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [source, setSource] = useState<AdminMerchantView | null>(null);
  const [mode, setMode] = useState<CopyMode>('fill_missing');
  const [plan, setPlan] = useState<CopyPlan | null>(null);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !port) return;
    let live = true;
    const t = window.setTimeout(() => {
      void port.directory({ q: search, page: 1, pageSize: 20 }).then((out) => {
        if (!live) return;
        if (out.ok) { setSources(out.value.items.filter((m) => m.merchantId !== target.merchantId)); setSourceError(null); }
        else setSourceError(readFailureMessage(out.failure));
      });
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [open, port, search, target.merchantId]);

  const reset = () => {
    setSearch('');
    setSource(null);
    setMode('fill_missing');
    setPlan(null);
    setApproved(false);
    setMessage(null);
    attempt.reset();
  };
  const close = () => { if (busy) return; reset(); onClose(); };

  const preview = async (from = source, copyMode = mode) => {
    if (!from || !port) return;
    setBusy(true);
    setMessage(null);
    setApproved(false);
    const out = await port.previewCopy(target.merchantId, from.merchantId, copyMode);
    setBusy(false);
    if (out.ok) setPlan(out.value);
    else {
      if (out.failure.kind === 'session') void backend!.client.signOut();
      setPlan(null);
      setMessage(writeFailureMessage(out.failure));
    }
  };

  const confirm = async () => {
    if (!plan || !source || !port || busy) return;
    setBusy(true);
    setMessage(null);
    const out = await attempt.run({ sourceId: source.merchantId, mode: plan.mode, planVersion: plan.planVersion },
      (b, key) => port.commitCopy(target.merchantId, b.sourceId, b.mode, b.planVersion, key));
    setBusy(false);
    if (out.ok) {
      reset();
      onCopied(out.value);
      return;
    }
    if (out.failure.kind === 'session') void backend!.client.signOut();
    if (out.failure.kind === 'preview_outdated') {
      await preview(source, plan.mode);
      setMessage(writeFailureMessage(out.failure));
      return;
    }
    setMessage(writeFailureMessage(out.failure));
  };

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
          <Button variant="outline" onClick={close} disabled={busy}>إلغاء</Button>
          {plan
            ? <Button variant={plan.mode === 'overwrite' ? 'danger' : 'primary'} loading={busy} disabled={writes === 0 || (needsApproval && !approved)} onClick={() => void confirm()}>
                {attempt.unresolved() ? 'إعادة المحاولة' : 'تأكيد النسخ'}
              </Button>
            : <Button loading={busy} disabled={!source} onClick={() => void preview()}>معاينة</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {message && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {message}
          </p>
        )}
        <Field label="التاجر المصدر" required>
          <div className="space-y-2">
            <SearchField label="بحث عن التاجر المصدر" placeholder="ابحث باسم التاجر أو هاتفه" value={search} onChange={(e) => { setSearch(e.target.value); }} />
            {sourceError && <p role="alert" className="text-sm text-red-800">{sourceError}</p>}
            {sources && (
              <ul className="max-h-44 divide-y divide-cream-dark overflow-y-auto rounded-xl border border-cream-deep" aria-label="نتائج البحث">
                {sources.map((m) => (
                  <li key={m.merchantId}>
                    <button
                      type="button"
                      aria-pressed={source?.merchantId === m.merchantId}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 ${source?.merchantId === m.merchantId ? 'bg-secondary-50 font-bold' : ''}`}
                      onClick={() => { setSource(m); setPlan(null); setMessage(null); }}
                    >
                      <span>{m.storeName}</span>
                      {!m.active && <Badge tone="danger">الطلبات موقوفة</Badge>}
                    </button>
                  </li>
                ))}
                {sources.length === 0 && <li className="px-3 py-3 text-sm text-ink-muted">لا توجد نتائج</li>}
              </ul>
            )}
          </div>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-bold">طريقة النسخ</legend>
          {MODES.map(([value, label, hint]) => (
            <label key={value} className="flex cursor-pointer items-start gap-2 rounded-xl border border-cream-deep p-3 text-sm has-[:checked]:border-secondary-400">
              <input type="radio" name="copy-mode" value={value} checked={mode === value} onChange={() => { setMode(value); setPlan(null); }} className="mt-1" />
              <span><b>{label}</b><span className="block text-ink-muted">{hint}</span></span>
            </label>
          ))}
        </fieldset>
        {plan && (
          <div className="space-y-3">
            <p className="text-sm" aria-live="polite">
              جديد: <b>{plan.counts.new}</b> · سيُستبدل: <b>{plan.counts.update}</b> · يبقى كما هو: <b>{plan.counts.kept}</b> · مطابق: <b>{plan.counts.same}</b>
            </p>
            {writes === 0 && <p className="rounded-xl bg-cream px-3 py-2 text-sm">لا يوجد ما يُنسخ بهذه الطريقة.</p>}
            <div className="max-h-56 overflow-y-auto rounded-xl border border-cream-deep">
              <table className="w-full text-sm">
                <thead className="bg-cream text-xs text-ink-muted">
                  <tr><th className="px-3 py-2 text-start">المنطقة</th><th className="px-3 py-2 text-start">سعر المصدر</th><th className="px-3 py-2 text-start">السعر الحالي</th><th className="px-3 py-2 text-start">النتيجة</th></tr>
                </thead>
                <tbody className="divide-y divide-cream-dark">
                  {plan.rows.map((r) => (
                    <tr key={r.areaId}>
                      <td className="px-3 py-2">{r.label}</td>
                      <td className="whitespace-nowrap px-3 py-2">{formatMoney(r.sourceFee)}{!r.sourceActive && ' (موقوف)'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.targetFee === null ? '—' : formatMoney(r.targetFee)}</td>
                      <td className="px-3 py-2"><Badge tone={CHANGE_LABEL[r.change][1]}>{CHANGE_LABEL[r.change][0]}</Badge></td>
                    </tr>
                  ))}
                  {plan.rows.length === 0 && <tr><td colSpan={4} className="px-3 py-3 text-center text-ink-muted">لا توجد أسعار عند التاجر المصدر</td></tr>}
                </tbody>
              </table>
            </div>
            {needsApproval && (
              <Toggle checked={approved} onChange={setApproved} label={`أؤكد استبدال ${plan.counts.update} سعر حالي لهذا الفرع`} />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
