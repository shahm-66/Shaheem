import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isRetryableReviewFailure,
  type CaptainRegistrationReviewPort,
  type CaptainRegistrationRow,
  type RegistrationDecision,
  type ReviewFailure,
} from '@/application/captainRegistrations';
import type { TablePage } from '@/application/tablePage';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { toast } from '@/shared/components/toast';
import { decisionMessage, failureMessage } from './messages';

/** The queue as the screen shows it: loading the first time, the server's rows, or a retryable failure. */
export type QueueState =
  | { phase: 'loading' }
  | { phase: 'ready'; data: TablePage<CaptainRegistrationRow>; refreshing: boolean }
  | { phase: 'error'; failure: ReviewFailure };

/** Creates a fresh idempotency key (RFC 4122 v4) for one decision attempt. */
const newKey = () => crypto.randomUUID();

/**
 * Review-queue state and the approve/reject command (D-A103).
 *
 * - The rows are always the server's answer: after every decision (success or a competing
 *   reviewer) the queue is read again, so it matches the backend across Admin sessions.
 * - The queue is read ten rows at a time (D-A119). When a decision empties the last page, the previous one opens.
 * - One decision at a time per row (`savingIds`); repeat clicks on a saving row are ignored.
 * - A decision keeps its `Idempotency-Key` while the failure is retryable (no answer, 5xx, busy,
 *   429), so pressing «تأكيد» again replays the same command and can never decide twice. Any
 *   definitive answer drops the key.
 * - `onSessionLost` runs when the backend session ended; the page then shows the sign-in card.
 */
export function useRegistrationQueue(port: CaptainRegistrationReviewPort, onSessionLost: () => void) {
  const [state, setState] = useState<QueueState>({ phase: 'loading' });
  const [page, setPage] = useState(1);
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const keys = useRef(new Map<string, string>());
  const saving = useRef(new Set<string>());
  const loadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    setState((s) => (s.phase === 'ready' ? { ...s, refreshing: true } : { phase: 'loading' }));
    const out = await port.listPending(page);
    if (seq !== loadSeq.current) return; // a newer read superseded this one
    if (out.ok) return setState({ phase: 'ready', data: out.value, refreshing: false });
    if (out.failure.kind === 'session') onSessionLost();
    setState({ phase: 'error', failure: out.failure });
  }, [port, onSessionLost, page]);

  useEffect(() => {
    void reload();
  }, [reload]);
  usePageClamp(state.phase === 'ready' ? state.data : null, page, setPage);

  // A decision answered after a page change re-reads the page on screen now.
  const latestReload = useRef(reload);
  latestReload.current = reload;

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
        await latestReload.current();
        return true;
      } finally {
        saving.current.delete(row.requestId);
        setSavingIds(new Set(saving.current));
      }
    },
    [port, onSessionLost],
  );

  return { state, setPage, reload, decide, savingIds };
}
