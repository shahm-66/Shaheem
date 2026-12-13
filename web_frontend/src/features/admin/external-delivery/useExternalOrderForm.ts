import { useCallback, useRef, useState } from 'react';
import {
  mayHaveBeenApplied,
  type AdminMerchantsPort,
  type AdminWriteFailure,
  type ExternalOrderDraft,
  type ExternalOrderReceipt,
  type ExternalQuoteView,
} from '@/application/adminMerchants';
import type { ExternalDraftErrors, ExternalDraftField } from '@/application/externalDelivery';
import type { Money } from '@/domain/types';
import { fieldMessage, OUTCOME_UNKNOWN, writeFailureMessage } from '../live/merchants/messages';
import { useWriteAttempt } from '../live/merchants/useWriteAttempt';

export type ExternalQuoteState =
  | { status: 'none' }
  | { status: 'loading' }
  /** `changedFrom`: the previous quote's fee, when a replacement quote has a different fee. */
  | { status: 'ok'; quote: ExternalQuoteView; changedFrom?: Money }
  | { status: 'failed'; message: string };

/** What a confirm led to; the page closes the review unless the outcome is unknown. */
export type ExternalSubmitOutcome =
  | { kind: 'created'; receipt: ExternalOrderReceipt }
  /** The server may have saved it: the form stays locked and «إعادة المحاولة» replays the same key and body. */
  | { kind: 'unknown'; message: string }
  /** A definitive refusal; `fields` go back under the inputs, `requoted` means a new fee must be confirmed, `reloadAreas` that an area must be chosen again. */
  | { kind: 'refused'; message: string; fields: ExternalDraftErrors; requoted: boolean; reloadAreas: boolean };

/** Server field → the page field that shows the message. */
const FIELD_OF: Record<string, ExternalDraftField> = {
  merchantId: 'merchantId', quoteId: 'areaId', destinationAreaId: 'areaId', destination: 'destination', placeId: 'destination',
  addressText: 'buildingDetails', buildingDetails: 'buildingDetails', customerPhone: 'customerPhone', deliveryNotes: 'notes',
  zoneReviewConfirmed: 'zoneConfirmed',
};

/**
 * The live «طلب كابتن خارجي» (R7, D-A114/D-A116). Choosing an area asks the server for a quote as this
 * Admin; the quoted fee is the one shown and charged while the quote is valid. Confirming sends the quote
 * id, never a fee.
 *
 * Retries: the first confirm creates one attempt (Idempotency-Key + exact payload, `useWriteAttempt`).
 * While its outcome is unknown the page is `locked` (no edits), and every retry replays that attempt, so
 * a lost answer never creates a second order. A definitive refusal ends it: an expired or used quote is
 * replaced by a fresh one, and the Admin must confirm the new fee, which starts a new attempt and key.
 */
export function useExternalOrderForm(port: Pick<AdminMerchantsPort, 'externalQuote' | 'createExternalOrder'>, onSessionEnded: () => void) {
  const [quote, setQuote] = useState<ExternalQuoteState>({ status: 'none' });
  const [locked, setLocked] = useState(false);
  const attempt = useWriteAttempt<ExternalOrderDraft>();
  // Only the newest quote request may set the state; a late answer for an older selection is ignored.
  const sequence = useRef(0);

  const requestQuote = useCallback(async (merchantId: string, areaId: string, previous?: Money): Promise<ExternalQuoteView | null> => {
    const mine = ++sequence.current;
    setQuote({ status: 'loading' });
    const out = await port.externalQuote(merchantId, areaId);
    if (mine !== sequence.current) return null;
    if (!out.ok) {
      if (out.failure.kind === 'session') onSessionEnded();
      setQuote({ status: 'failed', message: writeFailureMessage(out.failure) });
      return null;
    }
    const changedFrom = previous !== undefined && previous !== out.value.fee ? previous : undefined;
    setQuote({ status: 'ok', quote: out.value, changedFrom });
    return out.value;
  }, [port, onSessionEnded]);

  const clearQuote = useCallback(() => {
    sequence.current++;
    setQuote({ status: 'none' });
  }, []);

  const refused = (failure: AdminWriteFailure, extra: Partial<Extract<ExternalSubmitOutcome, { kind: 'refused' }>> = {}): ExternalSubmitOutcome => {
    const fields: ExternalDraftErrors = {};
    if (failure.kind === 'invalid') {
      for (const [field, code] of Object.entries(failure.fields)) {
        const target = FIELD_OF[field];
        if (target && !fields[target]) fields[target] = fieldMessage(code);
      }
    }
    return { kind: 'refused', message: writeFailureMessage(failure), fields, requoted: false, reloadAreas: false, ...extra };
  };

  /** Sends `draft` (or replays the pending attempt); see the hook's description for the outcomes. */
  const submit = useCallback(async (draft: ExternalOrderDraft): Promise<ExternalSubmitOutcome> => {
    const out = await attempt.run(draft, (body, key) => port.createExternalOrder(body, key));
    if (out.ok) {
      setLocked(false);
      return { kind: 'created', receipt: out.value };
    }
    const failure = out.failure;
    if (failure.kind === 'session') onSessionEnded();
    if (mayHaveBeenApplied(failure)) {
      setLocked(true);
      return { kind: 'unknown', message: OUTCOME_UNKNOWN };
    }
    setLocked(false);
    if (failure.kind === 'quote_expired' || failure.kind === 'quote_used'
      || (failure.kind === 'invalid' && (failure.fields.quoteId || failure.fields.destinationAreaId))) {
      await requestQuote(draft.merchantId, draft.areaId, quote.status === 'ok' ? quote.quote.fee : undefined);
      return refused(failure, { requoted: true });
    }
    if (failure.kind === 'ordering_unavailable') {
      clearQuote();
      return refused(failure, { reloadAreas: true });
    }
    return refused(failure);
  }, [attempt, port, onSessionEnded, requestQuote, clearQuote, quote]);

  /** Forgets every attempt and quote (a new order after a success). Never called while locked. */
  const reset = useCallback(() => {
    attempt.reset();
    setLocked(false);
    clearQuote();
  }, [attempt, clearQuote]);

  return { quote, requestQuote, clearQuote, locked, submit, pending: attempt.unresolved, reset };
}
