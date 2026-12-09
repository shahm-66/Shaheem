import { AlertTriangle } from 'lucide-react';
import type { CopyMode, CopyPlan, CopyPlanRow } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';
import { Badge } from '@/shared/components/ui';

export const COPY_MODE_LABEL: Record<CopyMode, string> = {
  fill_missing: 'إكمال الناقص فقط',
  overwrite: 'استبدال الأسعار المختلفة',
};

const CHANGE_LABEL: Record<CopyPlanRow['change'], [string, 'success' | 'warning' | 'neutral']> = {
  new: ['جديد', 'success'],
  update: ['سيُستبدل', 'warning'],
  same: ['مطابق', 'neutral'],
  kept: ['يبقى كما هو', 'neutral'],
};

/**
 * What a copied row does to the target's price active flag, read only from the server's preview row.
 * Coverage never changes in either copy mode (D-A95), so no effect here is a coverage change.
 */
export type CopyRowEffect = 'deactivates' | 'activates' | 'new_inactive' | null;

/**
 * Classifies one preview row. `deactivates` is definite: an inactive price makes the destination
 * unavailable for new orders whatever else holds. Whether the branch accepts orders today is not
 * known here (branch status and pickup are checked separately by the server), so no effect claims it.
 */
export function copyRowEffect(row: CopyPlanRow): CopyRowEffect {
  if (row.change === 'new') return row.sourceActive ? null : 'new_inactive';
  if (row.change !== 'update' || row.targetActive === row.sourceActive) return null;
  return row.sourceActive ? 'activates' : 'deactivates';
}

/**
 * True when a deactivating row was listed as orderable in the page's last pricing read. That flag
 * covers the area chain, coverage and an active price only, not the branch's own status or pickup, so
 * it is shown as a qualified snapshot hint, never as "accepts orders now".
 */
export const listedOrderable = (row: CopyPlanRow, orderableAreaIds?: ReadonlySet<string>) =>
  copyRowEffect(row) === 'deactivates' && !!orderableAreaIds?.has(row.areaId);

const EFFECT_TEXT: Record<Exclude<CopyRowEffect, null>, string> = {
  deactivates: 'السعر سيصبح موقوفاً، فلن تُقبل طلبات جديدة لهذه المنطقة بعد النسخ',
  activates: 'السعر سيصبح فعّالاً',
  new_inactive: 'يُنسخ السعر موقوفاً',
};
const LISTED_HINT = 'كانت مغطاة وسعرها فعّال في آخر قراءة لجدول الأسعار';

const activeText = (active: boolean | null) => (active === null ? '' : active ? 'فعّال' : 'موقوف');

/** The fee and active flag a row will have after this preview is committed. */
function after(row: CopyPlanRow): { fee: number | null; active: boolean | null } {
  return row.change === 'new' || row.change === 'update' ? { fee: row.sourceFee, active: row.sourceActive } : { fee: row.targetFee, active: row.targetActive };
}

/**
 * The reviewed copy (2026-12-08, approved option 1 of the price-copy design record): a compact
 * summary of the server's counts for the bound source, target and mode, then a keyboard-operable
 * «تفاصيل المعاينة» disclosure with each row's current and copied fee and active flag. Fees come from
 * the server in fils and use the shared money formatter. Target-only prices are not in the preview;
 * the note says they stay, without inventing a count for them.
 */
export function CopyPlanReview({ plan, sourceName, targetName, orderableAreaIds }: {
  plan: CopyPlan;
  sourceName: string;
  targetName: string;
  orderableAreaIds?: ReadonlySet<string>;
}) {
  const effects = plan.rows.map((r) => copyRowEffect(r));
  const listed = plan.rows.map((r) => listedOrderable(r, orderableAreaIds));
  const deactivates = effects.filter((e) => e === 'deactivates').length;
  const listedCount = listed.filter(Boolean).length;
  const writes = plan.counts.new + plan.counts.update;

  return (
    <section aria-label="ملخص المعاينة" className="space-y-3 rounded-xl bg-cream p-3 text-sm sm:p-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-ink-muted">من</dt><dd className="min-w-0 truncate font-bold">{sourceName}</dd>
        <dt className="text-ink-muted">إلى</dt><dd className="min-w-0 truncate font-bold">{targetName}</dd>
        <dt className="text-ink-muted">الطريقة</dt><dd className="font-bold">{COPY_MODE_LABEL[plan.mode]}</dd>
      </dl>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="أعداد المعاينة" aria-live="polite">
        <SummaryCount label="سعر جديد" value={plan.counts.new} />
        <SummaryCount label="سيُستبدل" value={plan.counts.update} />
        <SummaryCount label="مطابق" value={plan.counts.same} />
        <SummaryCount label="مختلف ويبقى كما هو" value={plan.counts.kept} />
      </ul>
      {plan.rows.length === 0 ? (
        <p role="status" className="rounded-lg bg-white px-3 py-2">لا توجد أسعار عند التاجر المصدر، فلا يوجد ما يُنسخ.</p>
      ) : writes === 0 ? (
        <p role="status" className="rounded-lg bg-white px-3 py-2">لا يوجد ما يُنسخ بهذه الطريقة: لن يتغير أي سعر.</p>
      ) : null}
      {deactivates > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {deactivates === 1 ? 'سعر واحد سيصبح موقوفاً، فلن تُقبل طلبات جديدة لمنطقته' : `${deactivates} أسعار ستصبح موقوفة، فلن تُقبل طلبات جديدة لمناطقها`} بعد النسخ. التغطية لا تتغير.
            {listedCount > 0 && ` ${listedCount === 1 ? 'منها منطقة واحدة كانت' : `منها ${listedCount} مناطق كانت`} مغطاة وسعرها فعّال في آخر قراءة لجدول الأسعار؛ قبول الطلبات يعتمد أيضاً على حالة الفرع ونقطة الاستلام.`}
          </span>
        </p>
      )}
      <p className="text-xs text-ink-muted">لا تتغير تغطية المناطق. الأسعار الموجودة عند هذا الفرع فقط لا تظهر هنا وتبقى كما هي. الطلبات السابقة تحتفظ برسومها.</p>
      {plan.rows.length > 0 && (
        <details className="group rounded-lg bg-white">
          <summary className="cursor-pointer rounded-lg px-3 py-2 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            تفاصيل المعاينة <span className="font-normal text-ink-muted">({plan.rows.length} منطقة)</span>
          </summary>
          <div className="max-h-64 overflow-auto border-t border-cream-dark">
            <table className="w-full min-w-[30rem] text-xs sm:text-sm">
              <thead className="sticky top-0 bg-cream text-ink-muted">
                <tr>
                  <th scope="col" className="px-2 py-2 text-start">المنطقة</th>
                  <th scope="col" className="px-2 py-2 text-start">الحالي</th>
                  <th scope="col" className="px-2 py-2 text-start">بعد النسخ</th>
                  <th scope="col" className="px-2 py-2 text-start">النتيجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-dark">
                {plan.rows.map((r, i) => {
                  const next = after(r);
                  const effect = effects[i];
                  return (
                    <tr key={r.areaId}>
                      <th scope="row" className="px-2 py-2 text-start font-normal">
                        {r.label}
                        {effect && <span className={`block text-xs ${effect === 'deactivates' ? 'font-bold text-amber-900' : 'text-ink-muted'}`}>{EFFECT_TEXT[effect]}</span>}
                        {listed[i] && <span className="block text-xs text-ink-muted">{LISTED_HINT}</span>}
                      </th>
                      <td className="whitespace-nowrap px-2 py-2">{r.targetFee === null ? 'لا سعر' : `${formatMoney(r.targetFee)} · ${activeText(r.targetActive)}`}</td>
                      <td className="whitespace-nowrap px-2 py-2">{next.fee === null ? 'لا سعر' : `${formatMoney(next.fee)} · ${activeText(next.active)}`}</td>
                      <td className="px-2 py-2"><Badge tone={CHANGE_LABEL[r.change][1]}>{CHANGE_LABEL[r.change][0]}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

/** One server count in the summary grid. */
function SummaryCount({ label, value }: { label: string; value: number }) {
  return (
    <li className="rounded-lg bg-white px-2 py-1.5 text-center">
      <b className="block text-base">{value}</b>
      <span className="text-xs text-ink-muted">{label}</span>
    </li>
  );
}
