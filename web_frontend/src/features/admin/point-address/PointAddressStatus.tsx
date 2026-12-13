import { useEffect, useState } from 'react';
import type { PointAddressFailure } from '@/application/pointAddress';
import { Button } from '@/shared/components/ui';
import type { PointAddressState } from './usePointAddress';

/** What the Admin reads for each outcome. A refusal is never worded as "no address". */
function messageOf(state: PointAddressState, kept: string): string | null {
  switch (state.status) {
    case 'idle': return null;
    case 'loading': return 'جارٍ جلب عنوان النقطة…';
    case 'found': return 'عنوان تقريبي من Google للنقطة المحددة على الخريطة.';
    case 'none': return `لا يوجد لدى Google عنوان لهذه النقطة. ${kept}`;
    case 'stopped': return `لم يُجلب عنوان النقطة. ${kept}`;
    case 'unsupported': return `جلب عنوان النقطة غير متاح في النسخة التجريبية. ${kept}`;
    case 'failed': return `${failureText(state.failure)} ${kept}`;
  }
}

function failureText(failure: PointAddressFailure): string {
  switch (failure.kind) {
    case 'denied': return 'خدمة العناوين غير متاحة: إعدادها ناقص أو رفضتها Google.';
    case 'quota': return 'انتهت الحصة المتاحة لطلبات العناوين من Google.';
    case 'rate_limited': return 'طلبات عناوين كثيرة خلال وقت قصير.';
    case 'session': return 'انتهت جلسة الدخول، فتعذّر جلب العنوان.';
    default: return 'تعذّر الاتصال بخدمة العناوين مؤقتاً.';
  }
}

/**
 * The outcome of the address lookup under a chosen point, with a manual retry that respects waiting times.
 * `kept` says what happens to the point when there is no address.
 */
export function PointAddressStatus({ state, onRetry, kept = 'الموقع المحدد محفوظ ويمكنك المتابعة.' }: { state: PointAddressState; onRetry: () => void; kept?: string }) {
  const failure = state.status === 'failed' ? state.failure : null;
  const wait = failure && 'retryAfterSeconds' in failure ? failure.retryAfterSeconds : 0;
  /** The failure whose waiting time is over. */
  const [waited, setWaited] = useState<PointAddressFailure | null>(null);
  useEffect(() => {
    if (!wait) return;
    // Timers take at most 2^31-1 ms; a longer wait would otherwise end at once.
    const timer = setTimeout(() => setWaited(failure), Math.min(wait * 1000, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [failure, wait]);

  const message = messageOf(state, kept);
  if (!message) return null;
  const blocked = !!wait && waited !== failure;
  const problem = state.status === 'failed';
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-xs" role="status">
      <span className={problem ? 'text-amber-800' : 'text-ink-muted'}>
        {message}{blocked && ` يمكن إعادة المحاولة بعد ${wait} ثانية.`}
      </span>
      {(problem || state.status === 'stopped') && (
        <Button variant="ghost" size="sm" disabled={blocked} onClick={onRetry}>إعادة جلب العنوان</Button>
      )}
    </div>
  );
}
