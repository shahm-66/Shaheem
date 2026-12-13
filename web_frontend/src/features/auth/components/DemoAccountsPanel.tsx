import { useState, type ReactNode } from 'react';
import { DemoToolsButton } from '@/features/demo/DemoToolsButton';
import { ChevronDown } from 'lucide-react';
import { useAppStore, type Session } from '@/app/state';
import { Button, Select, SimTag } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';
import { useDemoEntry } from '../hooks/useDemoSignIn';

/**
 * The one presenter panel on the login page, collapsed by default and opened only by its own
 * toggle (a failed sign-in never expands it): the Admin and Merchant demo accounts plus the
 * «أدوات العرض» tools. Each button opens its account without a password: demo
 * passwords are never saved, so this is also the way back in after a reload (D-A118).
 * D-A113 (2026-12-09): Captains use the Flutter app, so Captain accounts are not listed as demo
 * sign-ins. The web Captain simulator is kept, because demo orders progress through it, and is
 * reached only through the clearly labelled presenter row «محاكي الكابتن (للعرض)» below the tools.
 * Prototype only — a production login has no account list.
 */
export function DemoAccountsPanel() {
  const enterAccount = useDemoEntry();
  const merchants = useAppStore((s) => s.merchants);
  const captains = useAppStore((s) => s.captains);
  const [merchantId, setMerchantId] = useState(merchants[0]?.id ?? '');
  const [captainId, setCaptainId] = useState(captains[0]?.id ?? '');

  const [open, setOpen] = useState(false);
  const enterAs = (account: Session) => reportResult(enterAccount(account));

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="group mt-8 rounded-2xl border border-dashed border-sand-dark/50 bg-cream/50"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-ink-soft transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-4 w-4 transition-transform duration-150 group-open:rotate-180" aria-hidden />
        <span className="flex-1">أدوات وحسابات العرض</span>
        <SimTag>تجريبي</SimTag>
      </summary>
      <div className="space-y-2 px-4 pb-4">
        <p className="text-xs text-ink-muted">الدخول من هنا لا يحتاج إلى كلمة مرور.</p>
        <DemoRow label="الإدارة" onEnter={() => enterAs({ role: 'admin', id: 'admin' })} />
        {merchants.length === 0 && (
          <p className="text-xs text-ink-muted">لا توجد حسابات تجار بعد — ادخل كإدارة وأنشئها.</p>
        )}
        {merchants.length > 0 && (
        <DemoRow label="تاجر" onEnter={() => enterAs({ role: 'merchant', id: merchantId || merchants[0].id })}>
          <Select value={merchantId} onChange={(e) => setMerchantId(e.target.value)} aria-label="اختر حساب التاجر">
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>
                {m.businessName}
                {m.status !== 'active' ? ' (غير مفعّل)' : ''}
              </option>
            ))}
          </Select>
        </DemoRow>
        )}
        <div className="border-t border-dashed border-sand-dark/40 pt-3">
          <DemoToolsButton variant="inline" />
        </div>
        {captains.length > 0 && (
          <div className="space-y-1.5 border-t border-dashed border-sand-dark/40 pt-3">
            <p className="text-xs text-ink-muted">لتقديم مسار الطلب فقط: يعمل الكباتن من تطبيق كابتن شهم على الجوال.</p>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Select value={captainId} onChange={(e) => setCaptainId(e.target.value)} aria-label="كابتن محاكي الكابتن">
                  {captains.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                      {c.status !== 'active' ? ' (موقوف)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <Button variant="outline" size="md" className="shrink-0" onClick={() => enterAs({ role: 'captain', id: captainId || captains[0].id })}>
                محاكي الكابتن (للعرض)
              </Button>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

function DemoRow({ label, onEnter, children }: { label: string; onEnter: () => void; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-sm font-bold text-ink-soft">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
      <Button variant="outline" size="md" className="shrink-0" onClick={onEnter} aria-label={`الدخول كـ${label}`}>
        دخول
      </Button>
    </div>
  );
}
