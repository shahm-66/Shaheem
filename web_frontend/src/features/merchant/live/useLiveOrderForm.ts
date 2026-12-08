import { useCallback, useRef, useState } from 'react';
import type { CreateOrderDraft, DeliveryQuoteView, MerchantOrderView, MerchantPortalPort, MerchantWriteFailure } from '@/application/merchantPortal';
import type { Money } from '@/domain/types';
import { parseOrderTotal } from '@/domain/orderTotal';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone, normalizePhone } from '@/domain/phone';
import { merchantWriteMessage, ORDER_OUTCOME_UNKNOWN } from './messages';

export interface LiveOrderFields {
  areaId: string;
  customerName: string;
  customerPhone: string;
  deliveryNotes: string;
  /** «مجموع الطلب» as typed; blank = not entered. */
  goodsTotal: string;
}

export type QuoteState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'ok'; quote: DeliveryQuoteView }
  | { status: 'failed'; message: string };

/** What the review dialog shows: exactly the payload a confirm will send, never the live draft. */
export interface LiveOrderReview {
  quote: DeliveryQuoteView;
  draft: CreateOrderDraft;
  /** Set when a new quote replaced an expired or used one with a different fee. */
  changedFrom?: Money;
  /**
   * True while this review shows a sent attempt whose outcome is unknown (the answer was lost).
   * Confirming then replays the same key and payload; it never creates a second order.
   */
  outcomeUnknown?: boolean;
}

/**
 * One sent order attempt: the Idempotency-Key and the exact payload, kept together until the server's
 * answer is known. It survives closing and reopening the review during this visit to the form; draft
 * edits never change it.
 */
interface SentAttempt {
  key: string;
  quote: DeliveryQuoteView;
  draft: CreateOrderDraft;
}

type FieldErrors = Partial<Record<'areaId' | 'customerPhone' | 'goodsTotal', string>>;

const EMPTY: LiveOrderFields = { areaId: '', customerName: '', customerPhone: '', deliveryNotes: '', goodsTotal: '' };
const newKey = () => crypto.randomUUID();

/**
 * Refusals that prove the attempt made no order: the server checked it and said no. Anything else
 * (lost connection, outage, an answer this client cannot read, a session or rate limit, a concurrent
 * same-key request) leaves the outcome unknown, so the attempt is kept and replayed as sent.
 */
const isDefinitiveRefusal = (f: MerchantWriteFailure) =>
  f.kind === 'quote_expired' || f.kind === 'quote_used' || f.kind === 'ordering_unavailable' || f.kind === 'invalid';

/** Failures where the request may have reached the server and been saved. */
const mayHaveBeenSaved = (f: MerchantWriteFailure) => f.kind === 'network' || f.kind === 'unavailable' || f.kind === 'unexpected';

/**
 * The live «طلب كابتن» form (Slice B). Selecting an area asks the server for a quote, and that quoted
 * fee is what the Merchant sees and is charged while the quote is valid (owner decision 2026-12-06).
 * Confirm opens a review; submit sends the quote, never a fee.
 *
 * Retries (fix 2026-12-07): the first confirm of a review creates one attempt (key + exact payload).
 * Until the server's answer is known, every retry — inside the dialog, or after closing and reopening
 * it — replays that attempt unchanged, even after the quote's expiry time (the server replays a saved
 * order by key before it checks the quote). Only a definitive refusal ends the attempt: an expired or
 * used quote is then replaced by a fresh one and the review is shown again, and the Merchant must
 * confirm the new fee, which starts a new attempt with a new key. A refused destination re-reads the
 * destinations; server field errors go back to the fields.
 */
export function useLiveOrderForm(port: Pick<MerchantPortalPort, 'quote' | 'createOrder'>, events: { onCreated: (order: MerchantOrderView) => void; onDestinationsChanged: () => void }) {
  const [fields, setFields] = useState<LiveOrderFields>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [quote, setQuote] = useState<QuoteState>({ status: 'none' });
  const [review, setReview] = useState<LiveOrderReview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  /** Mirrors `attempt.current !== null` for rendering. */
  const [unresolved, setUnresolved] = useState(false);
  const attempt = useRef<SentAttempt | null>(null);
  const quoteGeneration = useRef(0);
  const eventsRef = useRef(events);
  eventsRef.current = events;

  const setAttempt = (next: SentAttempt | null) => {
    attempt.current = next;
    setUnresolved(next !== null);
  };

  const requestQuote = useCallback(async (areaId: string): Promise<DeliveryQuoteView | null> => {
    const mine = ++quoteGeneration.current;
    setQuote({ status: 'loading' });
    const out = await port.quote(areaId);
    if (mine !== quoteGeneration.current) return null;
    if (out.ok) {
      setQuote({ status: 'ok', quote: out.value });
      return out.value;
    }
    setQuote({ status: 'failed', message: merchantWriteMessage(out.failure) });
    if (out.failure.kind === 'ordering_unavailable') eventsRef.current.onDestinationsChanged();
    return null;
  }, [port]);

  const set = useCallback(<K extends keyof LiveOrderFields>(name: K, value: LiveOrderFields[K]) => {
    setFields((f) => ({ ...f, [name]: value }));
    setErrors((e) => ({ ...e, [name]: undefined }));
  }, []);

  const selectArea = useCallback((areaId: string) => {
    set('areaId', areaId);
    if (areaId) void requestQuote(areaId);
    else {
      quoteGeneration.current++;
      setQuote({ status: 'none' });
    }
  }, [requestQuote, set]);

  const validatePhone = useCallback(() => {
    setErrors((e) => ({ ...e, customerPhone: isValidOptionalPhone(fields.customerPhone) ? undefined : CUSTOMER_PHONE_ERROR }));
  }, [fields.customerPhone]);

  const validateGoods = useCallback(() => {
    const parsed = parseOrderTotal(fields.goodsTotal);
    setErrors((e) => ({ ...e, goodsTotal: parsed.ok ? undefined : parsed.error }));
  }, [fields.goodsTotal]);

  /**
   * Opens the review. With an unresolved attempt it shows that attempt (not the draft), so the next
   * confirm replays it. Otherwise it validates the draft and freezes it with the current quote.
   * Returns the first invalid field id for focus.
   */
  const openReview = useCallback((): keyof FieldErrors | null => {
    const sent = attempt.current;
    if (sent) {
      setSubmitError(ORDER_OUTCOME_UNKNOWN);
      setReview({ quote: sent.quote, draft: sent.draft, outcomeUnknown: true });
      return null;
    }
    const next: FieldErrors = {};
    if (!fields.areaId) next.areaId = 'اختر منطقة التوصيل.';
    if (!isValidOptionalPhone(fields.customerPhone)) next.customerPhone = CUSTOMER_PHONE_ERROR;
    const goods = parseOrderTotal(fields.goodsTotal);
    if (!goods.ok) next.goodsTotal = goods.error;
    setErrors(next);
    const first = (['areaId', 'customerPhone', 'goodsTotal'] as const).find((f) => next[f]);
    if (first || quote.status !== 'ok' || !goods.ok) return first ?? null;
    setSubmitError(null);
    setReview({
      quote: quote.quote,
      draft: {
        quoteId: quote.quote.quoteId,
        areaId: quote.quote.areaId,
        customerName: fields.customerName.trim() || undefined,
        customerPhone: fields.customerPhone.trim() ? normalizePhone(fields.customerPhone) : undefined,
        deliveryNotes: fields.deliveryNotes.trim() || undefined,
        goodsAmount: goods.fils,
      },
    });
    return null;
  }, [fields, quote]);

  /** Closes the dialog. An unresolved attempt is kept for the next confirm. */
  const closeReview = useCallback(() => {
    if (submitting) return;
    setReview(null);
    setSubmitError(null);
  }, [submitting]);

  /** Replaces a definitively refused quote and shows the review again; the Merchant confirms the new fee. */
  const requote = useCallback(async (previous: LiveOrderReview, failure: MerchantWriteFailure) => {
    const fresh = await requestQuote(previous.quote.areaId);
    if (!fresh) {
      setReview(null);
      return;
    }
    setSubmitError(merchantWriteMessage(failure));
    setReview({
      quote: fresh,
      draft: { ...previous.draft, quoteId: fresh.quoteId, areaId: fresh.areaId },
      changedFrom: fresh.fee !== previous.quote.fee ? previous.quote.fee : undefined,
    });
  }, [requestQuote]);

  const confirm = useCallback(async () => {
    if (!review || submitting) return;
    // The first confirm of a review starts the attempt; every later confirm replays it unchanged.
    const sent = attempt.current ?? { key: newKey(), quote: review.quote, draft: review.draft };
    setAttempt(sent);
    setSubmitting(true);
    setSubmitError(null);
    const out = await port.createOrder(sent.draft, sent.key);
    setSubmitting(false);
    if (out.ok) {
      setAttempt(null);
      setReview(null);
      setFields(EMPTY);
      setQuote({ status: 'none' });
      eventsRef.current.onCreated(out.value);
      return;
    }
    const failure = out.failure;
    if (!isDefinitiveRefusal(failure)) {
      // Unknown outcome: keep the attempt so a retry replays it and the server returns the original order.
      setSubmitError(mayHaveBeenSaved(failure) ? ORDER_OUTCOME_UNKNOWN : merchantWriteMessage(failure));
      setReview({ quote: sent.quote, draft: sent.draft, outcomeUnknown: true });
      return;
    }
    // The server refused this attempt: it made no order, so a new attempt may follow.
    setAttempt(null);
    const refused: LiveOrderReview = { quote: sent.quote, draft: sent.draft };
    if (failure.kind === 'quote_expired' || failure.kind === 'quote_used') return requote(refused, failure);
    if (failure.kind === 'ordering_unavailable') {
      setReview(null);
      setQuote({ status: 'failed', message: merchantWriteMessage(failure) });
      eventsRef.current.onDestinationsChanged();
      return;
    }
    if (failure.kind === 'invalid' && (failure.fields.customerPhone || failure.fields.goodsAmountFils)) {
      // The server's field rules won: show them on the fields and let the Merchant correct them.
      const message = (field: string, code: string) => merchantWriteMessage({ kind: 'invalid', fields: { [field]: code } });
      setReview(null);
      setErrors({
        customerPhone: failure.fields.customerPhone && message('customerPhone', failure.fields.customerPhone),
        goodsTotal: failure.fields.goodsAmountFils && message('goodsAmountFils', failure.fields.goodsAmountFils),
      });
      return;
    }
    setReview(refused);
    setSubmitError(merchantWriteMessage(failure));
  }, [port, requote, review, submitting]);

  return { fields, errors, quote, review, submitting, submitError, unresolved, set, selectArea, validatePhone, validateGoods, openReview, closeReview, confirm };
}
