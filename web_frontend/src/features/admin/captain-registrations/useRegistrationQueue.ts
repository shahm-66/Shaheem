import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isRetryableReviewFailure,
  type CaptainRegistrationReviewPort,
  type CaptainRegistrationRow,
  type RegistrationDecision,
  type ReviewFailure,
} from '@/application/captainRegistrations';
import { toast } from '@/shared/components/toast';
import { decisionMessage, failureMessage } from './messages';

/** The queue as the screen shows it: loading the first time, the server's rows, or a retryable failure. */
export type QueueState =
  | { phase: 'loading' }
  | { phase: 'ready'; rows: CaptainRegistrationRow[]; refreshing: boolean }
  | { phase: 'error'; failure: ReviewFailure };

/** Creates a fresh idempotency key (RFC 4122 v4) for one decision attempt. */
const newKey = () => crypto.randomUUID();

/**
 * Review-queue state and the approve/reject command (D-A103).
 *
 * - The rows are always the server's answer: after every decision (success or a competing
 *   reviewer) the queue is read again, so it matches the backend across Admin sessions.
 * - One decision at a time per row (`savingIds`); repeat clicks on a saving row are ignored.
 * - A decision keeps its `Idempotency-Key` while the failure is retryable (no answer, 5xx, busy,
 *   429), so pressing «تأكيد» again replays the same command and can never decide twice. Any
 *   definitive answer drops the key.
 * - `onSessionLost` runs when the backend session ended; the page then shows the sign-in card.
 */
export function useRegistrationQueue(port: CaptainRegistrationReviewPort, onSessionLost: () => void) {
  const [state, setState] = useState<QueueState>({ phase: 'loading' });
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const keys = useRef(new Map<string, string>());
  const saving = useRef(new Set<string>());
  const loadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    setState((s) => (s.phase === 'ready' ? { ...s, refreshing: true } : { phase: 'loading' }));
    const out = await port.listPending();
    if (seq !== loadSeq.current) return; // a newer read superseded this one
    if (out.ok) return setState({ phase: 'ready', rows: out.value, refreshing: false });
    if (out.failure.kind === 'session') onSessionLost();
    setState({ phase: 'error', failure: out.failure });
  }, [port, onSessionLost]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /**
   * Sends one decision. Returns `false` only when the same decision should be retried (the
   * confirmation stays open); otherwise `true` and the queue is re-read.
   */
  const decide = useCallback(
    async (row: CaptainRegistrationRow, decision: RegistrationDecision): Promise<boolean> => {
      if (saving.current.has(row.requestId)) return false;
      saving.current.add(row.requestId);
      setSavingIds(new Set(saving.current));
      const keyName = `${row.requestId}:${decision}`;
      const key = keys.current.get(keyName) ?? newKey();
      keys.current.set(keyName, key);
      try {
        const out = await port.decide(row.requestId, decision, key);
        if (!out.ok && isRetryableReviewFailure(out.failure)) {
          toast.error(failureMessage(out.failure), { description: 'أعد المحاولة؛ لن يُسجَّل القرار مرتين.' });
          return false;
        }
        keys.current.delete(keyName);
        if (out.ok) {
          const { kind, message } = decisionMessage(row, decision, out.value);
          toast[kind](message);
        } else if (out.failure.kind === 'session') {
          toast.error(failureMessage(out.failure));
          onSessionLost();
          return true;
        } else {
          toast.error(failureMessage(out.failure));
        }
        await reload();
        return true;
      } finally {
        saving.current.delete(row.requestId);
        setSavingIds(new Set(saving.current));
      }
    },
    [port, reload, onSessionLost],
  );

  return { state, reload, decide, savingIds };
}
