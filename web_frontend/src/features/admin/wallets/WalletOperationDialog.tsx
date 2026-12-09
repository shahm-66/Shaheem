import { useEffect, useState } from 'react';
import { AlertTriangle, MinusCircle, PlusCircle } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { CaptainView } from '@/shared/hooks/application';
import { checkWalletAmount, type WalletOperationKind } from '@/application/adminCaptainWallets';
import { formatMoney } from '@/domain/money';
import { MAX_DEBIT_REASON_LENGTH, blocksNewWork, debitReasonError } from '@/domain/wallet';
import { Button, Dialog, Field, Input, Textarea } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';
import { cn } from '@/shared/lib/cn';

type Errors = { amount?: string; reason?: string };

const COPY: Record<WalletOperationKind, { title: string; badge: string; amountLabel: string; confirm: string; done: string }> = {
  recharge: { title: 'شحن المحفظة', badge: 'عملية شحن لرصيد الكابتن', amountLabel: 'مبلغ الشحن (د.أ)', confirm: 'تأكيد الشحن', done: 'تم شحن المحفظة' },
  debit: { title: 'خصم من المحفظة', badge: 'عملية خصم من رصيد الكابتن', amountLabel: 'مبلغ الخصم (د.أ)', confirm: 'تأكيد الخصم', done: 'تم الخصم من المحفظة' },
};

const newOperationId = () => crypto.randomUUID();

/**
 * Demo «شحن المحفظة» / «خصم من المحفظة» (`/demo/admin/wallets` and the demo Captains page), the same
 * dialog shape as the live `LiveWalletOperationDialog` (Omar's dialog, D-A110) but over the demo
 * store: amount (+ required reason for a debit) → review with the expected balance → one store call.
 *
 * Rules (D-A109/D-A110, 2026-12-09): no 5.000 JOD limit on the amount or the resulting balance; a
 * debit may take the balance below zero and stays available on zero/negative rows; the review warns
 * when the expected balance is at or below −1.000 JOD (new work needs a balance above it). A recharge
 * is the amount only. The operation id is created when the dialog opens, so a doubled or retried
 * confirmation never moves money twice. A debit is a ledger adjustment, never revenue or earnings.
 */
export function WalletOperationDialog({ view, kind, onClose }: { view: CaptainView | null; kind: WalletOperationKind; onClose: () => void }) {
  const rechargeWallet = useAppStore((s) => s.rechargeWallet);
  const debitWallet = useAppStore((s) => s.debitWallet);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [errors, setErrors] = useState<Errors>({});
  const [operationId, setOperationId] = useState(newOperationId);
  const [submitting, setSubmitting] = useState(false);

  // A fresh, empty form and a new operation id each time the dialog opens for a Captain or operation.
  useEffect(() => {
    setAmount('');
    setReason('');
    setStep('form');
    setErrors({});
    setOperationId(newOperationId());
  }, [view?.captain.id, kind]);

  if (!view) return null;
  const debit = kind === 'debit';
  const copy = COPY[kind];
  const checked = checkWalletAmount(amount);
  const fils = checked.ok ? checked.fils : null;
  const after = fils === null ? null : view.balance + (debit ? -fils : fils);
  const blockedAfter = after !== null && blocksNewWork(after);
  const tone = debit ? 'text-primary' : 'text-secondary';

  /** Validates the form; moves to the review only when every field is valid. */
  const review = () => {
    const next: Errors = {};
    if (!checked.ok) next.amount = checked.message;
    const reasonError = debit ? debitReasonError(reason) : null;
    if (reasonError) next.reason = reasonError;
    setErrors(next);
    if (!next.amount && !next.reason) setStep('review');
  };

  const confirm = () => {
    if (submitting || fils === null) return;
    setSubmitting(true);
    const result = debit ? debitWallet(view.captain.id, fils, reason, operationId) : rechargeWallet(view.captain.id, fils, operationId);
    const ok = reportResult(result, `${copy.done}: ${view.captain.fullName} ${debit ? '−' : '+'}${formatMoney(fils)}`);
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`${copy.title} — ${view.captain.fullName}`}
      description={`الرصيد الحالي ${formatMoney(view.balance)}`}
      footer={
        step === 'form' ? (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={onClose}>إلغاء</Button>
            <Button variant={debit ? 'primary' : 'secondary'} className="flex-1 sm:flex-none" onClick={review}>مراجعة</Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setStep('form')} disabled={submitting}>رجوع</Button>
            <Button variant={debit ? 'danger' : 'secondary'} className="flex-1 sm:flex-none" onClick={confirm} loading={submitting}>{copy.confirm}</Button>
          </>
        )
      }
    >
      <div className={cn('mb-4 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold', debit ? 'bg-primary-50 text-primary' : 'bg-secondary-50 text-secondary')}>
        {debit ? <MinusCircle className="h-5 w-5" aria-hidden /> : <PlusCircle className="h-5 w-5" aria-hidden />}
        {copy.badge}
      </div>

      {step === 'form' ? (
        <div className="space-y-3">
          <Field label={copy.amountLabel} required error={errors.amount} htmlFor="demo-wallet-amount" hint="بالدينار الأردني، حتى ثلاث خانات عشرية.">
            <Input
              id="demo-wallet-amount"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amount: undefined })); }}
              inputMode="decimal"
              dir="ltr"
              placeholder="0.000"
              autoComplete="off"
              aria-invalid={!!errors.amount}
              className="rtl:text-right"
              onKeyDown={(e) => e.key === 'Enter' && review()}
            />
          </Field>
          {debit ? (
            <Field label="سبب الخصم" required error={errors.reason} htmlFor="demo-wallet-reason" hint="يُحفظ في سجل الحركات. لا يظهر للكابتن.">
              <Textarea
                id="demo-wallet-reason"
                value={reason}
                maxLength={MAX_DEBIT_REASON_LENGTH}
                onChange={(e) => { setReason(e.target.value); setErrors((x) => ({ ...x, reason: undefined })); }}
                aria-invalid={!!errors.reason}
              />
            </Field>
          ) : (
            <p className="text-sm text-ink-soft">سجّل الشحن بعد استلام المبلغ. طريقة استلام المبلغ خارج النظام.</p>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="divide-y divide-cream-deep rounded-xl bg-cream px-4">
            <Row label="الرصيد الحالي" value={formatMoney(view.balance)} />
            <Row label={debit ? 'مبلغ الخصم' : 'مبلغ الشحن'} value={fils === null ? '—' : `${debit ? '−' : '+'}${formatMoney(fils)}`} strong tone={tone} />
            <Row label="الرصيد المتوقع بعد العملية" value={after === null ? '—' : formatMoney(after)} strong />
          </dl>
          {blockedAfter && (
            <p role="note" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {debit
                ? 'بعد الخصم لن يتمكن الكابتن من استلام طلبات جديدة حتى يصبح رصيده أعلى من −1.000 د.أ.'
                : 'بعد الشحن سيبقى الرصيد دون الحد، ولن يتمكن الكابتن من استلام طلبات جديدة حتى يصبح رصيده أعلى من −1.000 د.أ.'}
            </p>
          )}
          <p className="text-xs text-ink-muted">
            {debit
              ? 'يُسجَّل قيد خصم واحد باسم المدير الحالي ووقت العملية والسبب. الخصم تعديل على المحفظة وليس من أرباح شهم. هذه عملية محاكاة.'
              : 'يُسجَّل قيد شحن واحد باسم المدير الحالي ووقت العملية. الشحن رصيد للكابتن وليس من أرباح شهم. هذه عملية محاكاة وليست تحويلاً إلكترونياً.'}
          </p>
        </div>
      )}
    </Dialog>
  );
}

/** One label/value line of the review summary; values are LTR money. */
function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd dir="ltr" className={cn(strong && 'font-bold', tone)}>{value}</dd>
    </div>
  );
}
