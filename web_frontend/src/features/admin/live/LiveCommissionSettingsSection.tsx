import { useId, useState } from 'react';
import { RotateCcw, Wallet } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { CommissionRateDraft, CommissionRateView } from '@/application/adminCommission';
import type { AdminReadFailure, AdminWriteFailure } from '@/application/adminMerchants';
import { COMMISSION_RATE_ERROR, formatPercentBp, formatPercentInput, parsePercentToBp } from '@/domain/commission';
import { Button, ConfirmDialog, Input, SettingsRow, SettingsSection } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { formatDate, formatTime } from '@/shared/lib/format';
import { readFailureMessage, writeFailureMessage } from './merchants/messages';
import { useAdminRead } from './merchants/useAdminRead';
import { useWriteAttempt } from './merchants/useWriteAttempt';

const HISTORY_SIZE = 5;
export const COMMISSION_RATE_UNCHANGED = 'النسبة الجديدة مطابقة للنسبة الحالية';
export const COMMISSION_RATE_STALE = 'غيّر مدير آخر النسبة. راجع النسبة الحالية ثم احفظ مجدداً.';
const FORBIDDEN = 'هذا الحساب لا يملك صلاحية إدارة العمولة.';

const readMessage = (f: AdminReadFailure) => (f.kind === 'forbidden' ? FORBIDDEN : readFailureMessage(f));
const writeMessage = (f: AdminWriteFailure) => (f.kind === 'forbidden' ? FORBIDDEN : writeFailureMessage(f));

/**
 * «إعدادات العمولة» on the real Admin settings: the server's one global rate, its edit (guarded by the
 * version the Admin saw, confirmed, sent once) and the recent audited changes. The server decides; a
 * failed read shows a retry, never the default rate.
 */
export function LiveCommissionSettingsSection() {
  const backend = useBackend();
  const rate = useAdminRead(() => backend!.adminCommission.rate(), 'commission-rate');
  const history = useAdminRead(() => backend!.adminCommission.history(HISTORY_SIZE), 'commission-history');
  const refresh = () => { rate.reload(true); history.reload(true); };

  return (
    <SettingsSection title="إعدادات العمولة" icon={<Wallet className="h-5 w-5" />}>
      {rate.state.status === 'loading' && <p role="status" className="px-5 py-4 text-sm text-ink-muted">جارٍ تحميل نسبة العمولة…</p>}
      {rate.state.status === 'failed' && <ReadFailed message={readMessage(rate.state.failure)} onRetry={() => rate.reload()} />}
      {rate.state.status === 'ok' && <RateEditor current={rate.state.value} onRefresh={refresh} />}
      <div className="px-5 py-4">
        <h3 className="mb-2 text-sm font-bold">آخر التغييرات</h3>
        {history.state.status === 'loading' && <p role="status" className="text-xs text-ink-muted">جارٍ التحميل…</p>}
        {history.state.status === 'failed' && <ReadFailed inline message={readMessage(history.state.failure)} onRetry={() => history.reload()} />}
        {history.state.status === 'ok' && (history.state.value.length === 0
          ? <p className="text-xs text-ink-muted">لا توجد تغييرات بعد</p>
          : (
            <ul className="space-y-1.5 text-xs text-ink-soft">
              {history.state.value.map((c) => (
                <li key={`${c.changedAt}-${c.previousBp}-${c.nextBp}`} className="flex flex-wrap gap-x-3">
                  <span className="font-medium text-ink">من <span dir="ltr">{formatPercentBp(c.previousBp)}</span> إلى <span dir="ltr">{formatPercentBp(c.nextBp)}</span></span>
                  <span>{c.adminName ?? 'مدير غير معروف'}</span>
                  <span className="whitespace-nowrap text-ink-muted">{formatDate(c.changedAt)}، {formatTime(c.changedAt)}</span>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </SettingsSection>
  );
}

function ReadFailed({ message, onRetry, inline = false }: { message: string; onRetry: () => void; inline?: boolean }) {
  return (
    <div role="alert" className={`flex flex-wrap items-center justify-between gap-2 text-sm text-ink-soft ${inline ? '' : 'px-5 py-4'}`}>
      <span>{message}</span>
      <Button variant="outline" size="sm" icon={<RotateCcw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
    </div>
  );
}

function RateEditor({ current, onRefresh }: { current: CommissionRateView; onRefresh: () => void }) {
  const backend = useBackend();
  const attempt = useWriteAttempt<CommissionRateDraft>();
  const inputId = useId();
  /** The typed text, or null while the field shows the current rate. */
  const [draft, setDraft] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  /** The change being confirmed; it keeps the version the Admin saw when pressing save. */
  const [pending, setPending] = useState<(CommissionRateDraft & { previousBp: number }) | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const cancel = () => { setDraft(null); setFieldError(null); };
  const review = () => {
    const rateBp = parsePercentToBp(draft ?? formatPercentInput(current.rateBp));
    if (rateBp === null) return setFieldError(COMMISSION_RATE_ERROR);
    if (rateBp === current.rateBp) return setFieldError(COMMISSION_RATE_UNCHANGED);
    setFieldError(null);
    setFailure(null);
    setPending({ rateBp, expectedUpdatedAt: current.updatedAt, previousBp: current.rateBp });
  };
  const close = () => {
    // Left with an unknown outcome: the change may be live, so read it again.
    if (attempt.unresolved()) onRefresh();
    attempt.reset();
    setFailure(null);
    setPending(null);
  };
  const confirm = async () => {
    if (!backend || !pending) return false;
    const out = await attempt.run({ rateBp: pending.rateBp, expectedUpdatedAt: pending.expectedUpdatedAt }, (body, key) => backend.adminCommission.changeRate(body, key));
    if (out.ok) {
      setDraft(null);
      onRefresh();
      toast.success(`أصبحت نسبة العمولة ${formatPercentBp(out.value.rateBp)}`);
      return true;
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    if (f.kind === 'stale' || (f.kind === 'invalid' && f.fields.commissionRateBps)) {
      const unchanged = f.kind === 'invalid' && f.fields.commissionRateBps === 'commission_rate_unchanged';
      setFieldError(f.kind === 'stale' ? COMMISSION_RATE_STALE : unchanged ? COMMISSION_RATE_UNCHANGED : COMMISSION_RATE_ERROR);
      onRefresh();
      return true;
    }
    setFailure(writeMessage(f));
    return false;
  };

  return (
    <>
      <SettingsRow label="النسبة الحالية">
        <b dir="ltr" data-testid="current-commission-rate" className="text-lg">{formatPercentBp(current.rateBp)}</b>
      </SettingsRow>
      <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <label htmlFor={inputId} className="text-sm font-bold text-ink sm:pt-2.5">النسبة الجديدة من رسوم التوصيل (%)</label>
        <div className="space-y-1">
          <form className="flex flex-wrap items-center gap-2 sm:justify-end" noValidate onSubmit={(e) => { e.preventDefault(); review(); }}>
            <div className="w-28">
              <Input id={inputId} dir="ltr" inputMode="decimal" autoComplete="off" value={draft ?? formatPercentInput(current.rateBp)}
                onChange={(e) => { setDraft(e.target.value); setFieldError(null); }}
                aria-invalid={!!fieldError} aria-describedby={fieldError ? `${inputId}-err` : undefined} />
            </div>
            <Button type="submit" disabled={!!pending}>حفظ</Button>
            <Button variant="outline" onClick={cancel} disabled={draft === null && !fieldError}>إلغاء</Button>
          </form>
          {fieldError && <p id={`${inputId}-err`} role="alert" className="text-[13px] font-medium text-red-700">{fieldError}</p>}
        </div>
      </div>
      <ConfirmDialog open={pending !== null} onClose={close} onConfirm={confirm} title="تغيير نسبة العمولة؟" confirmLabel="تأكيد التغيير">
        {pending && (
          <div className="space-y-3 text-sm">
            <p>من <b dir="ltr">{formatPercentBp(pending.previousBp)}</b> إلى <b dir="ltr" className="text-primary">{formatPercentBp(pending.rateBp)}</b></p>
            <p className="text-ink-soft">لا يتغير أي طلب ثُبّتت عمولته سابقاً.</p>
            {failure && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-800">{failure}</p>}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
