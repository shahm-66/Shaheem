import { useEffect, useState } from 'react';
import { AlertTriangle, MinusCircle, PlusCircle } from 'lucide-react';
import {
  MAX_RECHARGE_FILS,
  debitAmountError,
  isRetryableWalletFailure,
  previewBalance,
  rechargeAmountError,
  walletFailureMessage,
  type CaptainWalletPort,
  type CaptainWalletRow,
  type WalletOperationKind,
  type WalletOperationResult,
} from '@/application/captainWallets';
import { formatMoney, parseJodInput } from '@/domain/money';
import { Button, Dialog, Field, Input } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { cn } from '@/shared/lib/cn';

const newKey = () => crypto.randomUUID();

const COPY: Record<WalletOperationKind, { title: string; amountLabel: string; hint: string; confirm: string; done: string }> = {
  recharge: {
    title: 'شحن المحفظة',
    amountLabel: 'مبلغ الشحن (د.أ)',
    hint: `الحد الأقصى ${formatMoney(MAX_RECHARGE_FILS)} في العملية الواحدة. يمكن الشحن أكثر من مرة.`,
    confirm: 'تأكيد الشحن',
    done: 'تم شحن المحفظة',
  },
  debit: {
    title: 'خصم من المحفظة',
    amountLabel: 'مبلغ الخصم (د.أ)',
    hint: 'لا يتجاوز الرصيد الحالي. الخصم الإداري تسوية رصيد، وليس من أرباح شهم.',
    confirm: 'تأكيد الخصم',
    done: 'تم الخصم من المحفظة',
  },
};

/**
 * One dialog for both wallet actions (owner, 2026-12-06), visually distinct: recharge (green, +) and
 * debit (maroon, −). Amount → review with the expected balance → explicit confirmation → one server
 * call with an `Idempotency-Key` created when the dialog opens (reused on retry, so a lost answer
 * never moves money twice). Success is shown only after the server confirms; the balance shown
 * afterwards is the one the server returned. No «مرجع السبب» field (removed by the owner).
 */
export function WalletOperationDialog({
  port,
  row,
  kind,
  onClose,
  onApplied,
}: {
  port: CaptainWalletPort;
  row: CaptainWalletRow | null;
  kind: WalletOperationKind;
  onClose: () => void;
  onApplied: (captainUserId: string, result: WalletOperationResult) => void;
}) {
  const [amount, setAmount] = useState('');
  const [step, setStep] = useState<'amount' | 'review'>('amount');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [key, setKey] = useState(newKey);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setAmount('');
    setStep('amount');
    setError(null);
    setFailure(null);
    setKey(newKey());
  }, [row?.captainUserId, kind]);

  if (!row) return null;
  const copy = COPY[kind];
  const debit = kind === 'debit';
  const fils = parseJodInput(amount);

  const review = () => {
    const message = debit ? debitAmountError(fils, row.balanceFils) : rechargeAmountError(fils);
    if (message) return setError(message);
    setError(null);
    setFailure(null);
    setStep('review');
  };

  const confirm = async () => {
    if (submitting || fils === null) return;
    setSubmitting(true);
    setFailure(null);
    const out = await port.apply(row.captainUserId, kind, fils, key);
    setSubmitting(false);
    if (!out.ok) {
      setFailure(walletFailureMessage(out.failure));
      // A definitive refusal ends this attempt: a new attempt gets a new key. A lost answer keeps it.
      if (!isRetryableWalletFailure(out.failure)) setKey(newKey());
      return;
    }
    toast.success(copy.done, { description: `${row.fullName}: الرصيد الآن ${formatMoney(out.value.balanceAfterFils)}` });
    onApplied(row.captainUserId, out.value);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={() => !submitting && onClose()}
      size="sm"
      title={`${copy.title} — ${row.fullName}`}
      description={`الرصيد الحالي على الخادم ${formatMoney(row.balanceFils)}`}
      footer={
        step === 'amount' ? (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={onClose}>إلغاء</Button>
            <Button variant={debit ? 'primary' : 'secondary'} className="flex-1 sm:flex-none" onClick={review}>مراجعة</Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setStep('amount')} disabled={submitting}>رجوع</Button>
            <Button variant={debit ? 'danger' : 'secondary'} className="flex-1 sm:flex-none" onClick={confirm} loading={submitting}>{copy.confirm}</Button>
          </>
        )
      }
    >
      <div className={cn('mb-4 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold', debit ? 'bg-primary-50 text-primary' : 'bg-secondary-50 text-secondary')}>
        {debit ? <MinusCircle className="h-5 w-5" aria-hidden /> : <PlusCircle className="h-5 w-5" aria-hidden />}
        {debit ? 'عملية خصم من رصيد الكابتن' : 'عملية شحن لرصيد الكابتن'}
      </div>
      {step === 'amount' ? (
        <Field label={copy.amountLabel} required error={error} hint={copy.hint} htmlFor="wallet-amount">
          <Input
            id="wallet-amount"
            value={amount}
            onChange={(e) => { setAmount(e.target.value); setError(null); }}
            inputMode="decimal"
            dir="ltr"
            placeholder="0.000"
            autoComplete="off"
            aria-invalid={!!error}
            className="rtl:text-right"
            onKeyDown={(e) => e.key === 'Enter' && review()}
          />
        </Field>
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="divide-y divide-cream-deep rounded-xl bg-cream px-4">
            <Row label="الرصيد الحالي" value={formatMoney(row.balanceFils)} />
            <Row label={debit ? 'مبلغ الخصم' : 'مبلغ الشحن'} value={`${debit ? '−' : '+'}${formatMoney(fils!)}`} strong tone={debit ? 'text-primary' : 'text-secondary'} />
            <Row label="الرصيد المتوقع بعد العملية" value={formatMoney(previewBalance(row.balanceFils, kind, fils!))} strong />
          </dl>
          <p className="text-xs text-ink-muted">
            {debit ? 'سيُسجَّل الخصم على الخادم كتعديل إداري في سجل حركات المحفظة.' : 'تأكيدك يعني أنك تحققت من استلام المبلغ من الكابتن خارج النظام.'} لا يُعرض أي نجاح قبل تأكيد الخادم.
          </p>
          {failure && (
            <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> <span>{failure}</span>
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd className={cn('whitespace-nowrap', strong && 'font-extrabold', tone)}>{value}</dd>
    </div>
  );
}
