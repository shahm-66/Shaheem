import { useCallback, useRef, useState } from 'react';
import type { DeliveryQuoteView, MerchantOrderView, MerchantPortalPort, MerchantWriteFailure } from '@/application/merchantPortal';
import type { Money } from '@/domain/types';
import { parseOrderTotal } from '@/domain/orderTotal';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone, normalizePhone } from '@/domain/phone';
import { merchantWriteMessage } from './messages';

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

export interface LiveOrderReview {
  quote: DeliveryQuoteView;
  /** Set when a new quote replaced an expired or used one with a different fee. */
  changedFrom?: Money;
  goodsAmount?: Money;
}

type FieldErrors = Partial<Record<'areaId' | 'customerPhone' | 'goodsTotal', string>>;

const EMPTY: LiveOrderFields = { areaId: '', customerName: '', customerPhone: '', deliveryNotes: '', goodsTotal: '' };
const newKey = () => crypto.randomUUID();

/**
 * The live «طلب كابتن» form (Slice B). Selecting an area asks the server for a quote, and that quoted
 * fee is what the Merchant sees and is charged while the quote is valid (owner decision 2026-12-06).
 * Confirm opens a review; submit sends the quote, never a fee. One Idempotency-Key covers one review,
 * so retrying after a lost answer cannot create a second order. An expired or used quote is replaced
 * by a fresh one and the review is shown again, with the old fee when it changed; nothing is sent
 * until the Merchant confirms the new fee. A refused destination re-reads the destinations.
 */
export function useLiveOrderForm(port: Pick<MerchantPortalPort, 'quote' | 'createOrder'>, events: { onCreated: (order: MerchantOrderView) => void; onDestinationsChanged: () => void }) {
  const [fields, setFields] = useState<LiveOrderFields>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [quote, setQuote] = useState<QuoteState>({ status: 'none' });
  const [review, setReview] = useState<LiveOrderReview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const quoteGeneration = useRef(0);
  const eventsRef = useRef(events);
  eventsRef.current = events;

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

  /** Validates, then opens the review with the quoted fee. Returns the first invalid field id for focus. */
  const openReview = useCallback((): keyof FieldErrors | null => {
    const next: FieldErrors = {};
    if (!fields.areaId) next.areaId = 'اختر منطقة التوصيل.';
    if (!isValidOptionalPhone(fields.customerPhone)) next.customerPhone = CUSTOMER_PHONE_ERROR;
    const goods = parseOrderTotal(fields.goodsTotal);
    if (!goods.ok) next.goodsTotal = goods.error;
    setErrors(next);
    const first = (['areaId', 'customerPhone', 'goodsTotal'] as const).find((f) => next[f]);
    if (first || quote.status !== 'ok' || !goods.ok) return first ?? null;
    key.current = newKey();
    setSubmitError(null);
    setReview({ quote: quote.quote, goodsAmount: goods.fils });
    return null;
  }, [fields, quote]);

  const closeReview = useCallback(() => {
    if (submitting) return;
    setReview(null);
    setSubmitError(null);
  }, [submitting]);

  /** Replaces a refused quote and shows the review again; a new order attempt gets a new key. */
  const requote = useCallback(async (previous: LiveOrderReview, failure: MerchantWriteFailure) => {
    const fresh = await requestQuote(previous.quote.areaId);
    if (!fresh) {
      setReview(null);
      return;
    }
    key.current = newKey();
    setSubmitError(merchantWriteMessage(failure));
    setReview({ quote: fresh, goodsAmount: previous.goodsAmount, changedFrom: fresh.fee !== previous.quote.fee ? previous.quote.fee : undefined });
  }, [requestQuote]);

  const confirm = useCallback(async () => {
    if (!review || submitting || !key.current) return;
    setSubmitting(true);
    setSubmitError(null);
    const out = await port.createOrder(
      {
        quoteId: review.quote.quoteId,
        areaId: review.quote.areaId,
        customerName: fields.customerName.trim() || undefined,
        customerPhone: fields.customerPhone.trim() ? normalizePhone(fields.customerPhone) : undefined,
        deliveryNotes: fields.deliveryNotes.trim() || undefined,
        goodsAmount: review.goodsAmount,
      },
      key.current,
    );
    setSubmitting(false);
    if (out.ok) {
      key.current = null;
      setReview(null);
      setFields(EMPTY);
      setQuote({ status: 'none' });
      eventsRef.current.onCreated(out.value);
      return;
    }
    const failure = out.failure;
    if (failure.kind === 'quote_expired' || failure.kind === 'quote_used') return requote(review, failure);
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
    // Network, outage or an unexpected answer: keep the same key so a retry replays, never duplicates.
    setSubmitError(merchantWriteMessage(failure));
  }, [fields, port, requote, review, submitting]);

  return { fields, errors, quote, review, submitting, submitError, set, selectArea, validatePhone, validateGoods, openReview, closeReview, confirm };
}
