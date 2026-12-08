import { Link } from 'react-router-dom';
import { CloudOff, RotateCcw } from 'lucide-react';
import { Button, Card } from '@/shared/components/ui';

export const SESSION_CHECK_UNAVAILABLE = 'تعذّر التحقق من جلستك لأن خادم شهم لا يستجيب الآن، لذلك لم تُفتح الصفحة. أعد المحاولة بعد قليل.';

/**
 * Shown instead of a protected area when a reload's session restore could not reach the server
 * (outage, timeout, temporary gate). This is not a sign-out: the session may still be valid, so it
 * offers a retry and the area stays closed until the server confirms the session (2026-12-07).
 */
export function SessionCheckUnavailable({ onRetry, signInPath, signInLabel }: { onRetry: () => void; signInPath: string; signInLabel: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream px-4">
      <Card className="w-full max-w-md space-y-4 p-5">
        <h1 className="flex items-center gap-2 font-bold text-ink">
          <CloudOff className="h-5 w-5 text-ink-muted" aria-hidden />
          تعذّر التحقق من الجلسة
        </h1>
        <p role="alert" className="text-sm leading-relaxed text-ink-soft">{SESSION_CHECK_UNAVAILABLE}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button icon={<RotateCcw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
          <Link to={signInPath} className="text-sm font-bold text-primary hover:underline">{signInLabel}</Link>
        </div>
      </Card>
    </main>
  );
}
