import { useState } from 'react';
import { AlertTriangle, MinusCircle, PlusCircle } from 'lucide-react';
import { useBackend } from '@/app/backend';
import {
  MAX_DEBIT_REASON_LENGTH,
  checkWalletAmount,
  expectedBalanceExact,
  wouldBlockNewWork,
  type CaptainWalletView,
  type DebitDraft,
  type RechargeDraft,
  type WalletOperationKind,
  type WalletReceiptView,
} from '@/application/adminCaptainWallets';
import type { AdminWriteFailure } from '@/application/adminMerchants';
import { formatExactFils } from '@/domain/money';
import { Button, Dialog, Field, Input, Textarea } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { cn } from '@/shared/lib/cn';
import { writeFailureMessage } from '../merchants/messages';
import { useWriteAttempt } from '../merchants/useWriteAttempt';

type Draft = RechargeDraft | DebitDraft;
type Errors = { amountFils?: string; reason?: string };

const COPY: Record<WalletOperationKind, { title: string; badge: string; amountLabel: string; confirm: string; done: string }> = {
  recharge: { title: 'شحن المحفظة', badge: 'عملية شحن لرصيد الكابتن', amountLabel: 'مبلغ الشحن (د.أ)', confirm: 'تأكيد الشحن', done: 'تم شحن المحفظة' },
  debit: { title: 'خصم من المحفظة', badge: 'عملية خصم من رصيد الكابتن', amountLabel: 'مبلغ الخصم (د.أ)', confirm: 'تأكيد الخصم', done: 'تم الخصم من المحفظة' },
};

/** Inline Arabic copy for the R5 field codes; unknown codes fall back to a generic message. */
const FIELD_MESSAGES: Record<string, string> = {
  amount_required: 'أدخل المبلغ',
  amount_not_integer: 'المبلغ بثلاث خانات عشرية كحد أقصى (فلس)',
  amount_must_be_number: 'أدخل مبلغاً صحيحاً بالدينار',
  amount_must_be_positive: 'المبلغ يجب أن يكون أكبر من صفر',
  amount_out_of_range: 'المبلغ أكبر من المسموح',
  balance_out_of_range: 'الرصيد الناتج خارج النطاق المسموح',
  reason_required: 'اكتب سبب الخصم',
  reason_too_long: `سبب الخصم طويل جداً (${MAX_DEBIT_REASON_LENGTH} حرف كحد أقصى)`,
};
const fieldMessage = (code: string) => FIELD_MESSAGES[code] ?? 'قيمة غير صالحة';

function failureMessage(f: AdminWriteFailure): string {
  if (f.kind === 'not_found') return 'لم يعد لهذا الكابتن محفظة على الخادم. حدّث القائمة.';
  if (f.kind === 'forbidden') return 'هذا الحساب لا يملك صلاحية إدارة المحافظ.';
  return writeFailureMessage(f);
}

const shown = (exact: string | null) => (exact === null ? 'غير متاح' : formatExactFils(exact) ?? 'غير متاح');

/**
 * «شحن المحفظة» / «خصم من المحفظة» on the live `/admin/wallets` (D-A109, D-A110, 2026-12-09), taken
 * from Omar's `WalletOperationDialog` (branch `Omar-Shaheem`): one dialog, recharge (green, +) and
 * debit (maroon, −), amount → review with the expected balance → explicit confirmation → one R5 call.
 *
 * Changed from Omar's version to match the owner's rules:
 * - No 5.000 JOD limit on the amount or the balance, and the balance never caps a debit (D-A109).
 * - Recharge is the amount only: collecting the money is outside the system (D-A110).
 * - Debit adds the required audit reason (R5 server rule); the reason never reaches the Captain.
 * - The `Idempotency-Key` and exact body are kept until the answer is known (`useWriteAttempt`): a
 *   lost answer is retried with the same key, so money never moves twice. Inputs lock meanwhile.
 * - Success is shown only from the server's receipt; the page re-reads the list afterwards.
 * - The expected balance and the blocked-work warning are previews; the server decides the badge.
 */
export function LiveWalletOperationDialog({
  row,
  kind,
  onClose,
  onApplied,
}: {
  row: CaptainWalletView | null;
  kind: WalletOperationKind;
  onClose: () => void;
  onApplied: (receipt: WalletReceiptView) => void;
}) {
  const backend = useBackend();
  const attempt = useWriteAttempt<Draft>();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const debit = kind === 'debit';
  const copy = COPY[kind];
  const locked = !!attempt.unresolved();

  const close = () => {
    if (saving) return;
    setAmount('');
    setReason('');
    setStep('form');
    setErrors({});
    setFailure(null);
    attempt.reset();
    onClose();
  };

  /** The body to send: the unresolved one when a retry is pending, else the validated form. */
  const draftFromForm = (): Draft | null => {
    const next: Errors = {};
    const checked = checkWalletAmount(amount);
    if (!checked.ok) next.amountFils = checked.message;
    const cleanReason = reason.trim();
    if (debit && !cleanReason) next.reason = fieldMessage('reason_required');
    else if (debit && cleanReason.length > MAX_DEBIT_REASON_LENGTH) next.reason = fieldMessage('reason_too_long');
    setErrors(next);
    if (!checked.ok || Object.keys(next).length) return null;
    return debit ? { amountFils: checked.fils, reason: cleanReason } : { amountFils: checked.fils };
  };

  const review = () => {
    setFailure(null);
    if (draftFromForm()) setStep('review');
  };

  const confirm = async () => {
    if (!row || !backend || saving) return;
    const body = attempt.unresolved() ?? draftFromForm();
    if (!body) return setStep('form');
    setSaving(true);
    setFailure(null);
    const port = backend.adminCaptainWallets;
    const out = await attempt.run(body, (b, key) => ('reason' in b ? port.debit(row.userId, b, key) : port.recharge(row.userId, { amountFils: b.amountFils }, key)));
    setSaving(false);
    if (out.ok) {
      const balance = shown(out.value.balanceAfterExact);
      toast.success(copy.done, { description: `${row.fullName}: الرصيد الآن ${balance}${out.value.allowsNewWork ? '' : ' — الرصيد دون الحد'}` });
      onApplied(out.value);
      setSaving(false);
      attempt.reset();
      setAmount('');
        setReason('');
      setStep('form');
      onClose();
      return;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    if (out.failure.kind === 'invalid') {
      const f = out.failure.fields;
      setErrors({
        amountFils: f.amountFils ? fieldMessage(f.amountFils) : undefined,
        reason: f.reason ? fieldMessage(f.reason) : undefined,
      });
      setStep('form');
    }
    setFailure(failureMessage(out.failure));
  };

  if (!row) return null;
  const draft = attempt.unresolved();
  const checked = checkWalletAmount(amount);
  const amountFils = draft?.amountFils ?? (checked.ok ? checked.fils : null);
  const after = amountFils === null ? null : expectedBalanceExact(row.balanceExact, kind, amountFils);
  const blockedAfter = after !== null && wouldBlockNewWork(after);
  const tone = debit ? 'text-primary' : 'text-secondary';

  return (
    <Dialog
      open
      onClose={close}
      size="sm"
      title={`${copy.title} — ${row.fullName}`}
      description={`الرصيد الحالي على الخادم ${shown(row.balanceExact)}`}
      footer={
        step === 'form' && !locked ? (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={close}>إلغاء</Button>
            <Button variant={debit ? 'primary' : 'secondary'} className="flex-1 sm:flex-none" onClick={review}>مراجعة</Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => (locked ? close() : setStep('form'))} disabled={saving}>{locked ? 'إغلاق' : 'رجوع'}</Button>
            <Button variant={debit ? 'danger' : 'secondary'} className="flex-1 sm:flex-none" onClick={() => void confirm()} loading={saving}>{locked ? 'إعادة المحاولة' : copy.confirm}</Button>
          </>
        )
      }
    >
      <div className={cn('mb-4 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold', debit ? 'bg-primary-50 text-primary' : 'bg-secondary-50 text-secondary')}>
        {debit ? <MinusCircle className="h-5 w-5" aria-hidden /> : <PlusCircle className="h-5 w-5" aria-hidden />}
        {copy.badge}
      </div>

      {step === 'form' && !locked ? (
        <div className="space-y-3">
          <Field label={copy.amountLabel} required error={errors.amountFils} htmlFor="wallet-amount" hint="بالدينار الأردني، حتى ثلاث خانات عشرية.">
            <Input
              id="wallet-amount"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amountFils: undefined })); }}
              inputMode="decimal"
              dir="ltr"
              placeholder="0.000"
              autoComplete="off"
              aria-invalid={!!errors.amountFils}
              className="rtl:text-right"
              onKeyDown={(e) => e.key === 'Enter' && review()}
            />
          </Field>
          {debit ? (
            <Field label="سبب الخصم" required error={errors.reason} htmlFor="wallet-reason" hint="يُحفظ في سجل التدقيق. لا يظهر للكابتن.">
              <Textarea
                id="wallet-reason"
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
            <Row label="الرصيد الحالي" value={shown(row.balanceExact)} />
            <Row label={debit ? 'مبلغ الخصم' : 'مبلغ الشحن'} value={amountFils === null ? '—' : `${debit ? '−' : '+'}${shown(String(amountFils))}`} strong tone={tone} />
            <Row label="الرصيد المتوقع بعد العملية" value={shown(after)} strong />
          </dl>
          {blockedAfter && (
            <p role="note" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {debit
                ? 'بعد الخصم لن يتمكن الكابتن من استلام طلبات جديدة حتى يصبح رصيده أعلى من −1.000 د.أ.'
                : 'بعد الشحن سيبقى الرصيد دون الحد، ولن يتمكن الكابتن من استلام طلبات جديدة حتى يصبح رصيده أعلى من −1.000 د.أ.'}
            </p>
          )}
          {!locked && <p className="text-ink-soft">ستُنفَّذ العملية مرة واحدة على خادم شهم بعد التأكيد.</p>}
        </div>
      )}

      {failure && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
    </Dialog>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd dir="ltr" className={cn(strong && 'font-bold', tone)}>{value}</dd>
    </div>
  );
}
