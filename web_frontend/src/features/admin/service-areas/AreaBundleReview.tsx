import { governorateName } from '@/domain/governorates';
import type { BundlePlan, BundlePlanNode } from '@/application/areaBundle';
import { Badge } from '@/shared/components/ui';

const EXISTING = 'موجودة مسبقاً — لن تُنشأ مجدداً';

function NodeLine({ node }: { node: BundlePlanNode }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-medium break-words">{node.name}</span>
      {node.status === 'existing' ? <Badge tone="neutral">{EXISTING}</Badge> : <Badge tone="success">جديدة</Badge>}
      {node.existingInactive && <Badge tone="warning">متوقفة وتبقى متوقفة</Badge>}
    </span>
  );
}

/**
 * «مراجعة حزمة المناطق»: the read-only summary computed by `planAreaBundle` — governorate, tree,
 * and separate counts for new areas, new subdivisions and reused records. Nothing is written here.
 */
export function AreaBundleReview({ plan, governorate }: { plan: BundlePlan; governorate?: string }) {
  return (
    <div className="space-y-4">
      <p className="text-sm">
        {/* `governorate`: the live page's server name; the demo looks its code up in the static list. */}
        المحافظة: <b>{governorate ?? governorateName(plan.governorateId)}</b>
      </p>
      <dl className="grid grid-cols-3 gap-2 text-center" aria-label="ملخص الحزمة">
        {[
          ['مناطق جديدة', plan.newRoots],
          ['تفرعات جديدة', plan.newChildren],
          ['سجلات موجودة تُستخدم', plan.reused],
        ].map(([label, n]) => (
          <div key={label} className="rounded-xl border border-cream-dark p-2">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="text-lg font-bold" dir="ltr">{n}</dd>
          </div>
        ))}
      </dl>
      <ul className="space-y-2 rounded-xl border border-cream-dark p-3 text-sm" aria-label="شجرة الحزمة">
        {plan.roots.map((r) => (
          <li key={r.key}>
            <NodeLine node={r} />
            {r.children.length > 0 && (
              <ul className="mt-1 space-y-1 border-s-2 border-sand-dark ps-3">
                {r.children.map((c) => (
                  <li key={c.key}><NodeLine node={c} /></li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <p className="rounded-xl bg-cream p-3 text-sm text-ink-soft">إضافة المناطق لا تفعّل تغطيتها للتجار ولا تضيف أسعار توصيل.</p>
    </div>
  );
}
