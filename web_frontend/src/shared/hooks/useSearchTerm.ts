import { useCallback, useEffect, useRef, useState } from 'react';

export const SEARCH_DELAY_MS = 300;
/** Controls that only search (no list to browse) wait for this many characters, or for Enter. */
export const SEARCH_ONLY_MIN_LENGTH = 2;

/** Letters that count: surrounding spaces, Arabic diacritics and tatweel do not make a search more precise. */
export const searchLength = (text: string) => [...text.trim().replace(/[\p{M}ـ]/gu, '')].length;

/**
 * The text of a remote search box and the `term` the server is asked for (2026-12-13). Typing applies
 * the trimmed text 300 ms after the last key; a text shorter than `minLength` asks for nothing unless
 * `submit` (Enter) applies it. `onApply` runs with every new term, for example to return to page 1.
 *
 * A directory uses the default `minLength` 1: an empty term is its ordinary first page, so clearing the
 * box reads once. A search-only control passes `SEARCH_ONLY_MIN_LENGTH` and sends nothing for an empty term.
 */
export function useSearchTerm({ minLength = 1, onApply }: { minLength?: number; onApply?: () => void } = {}) {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  /** The short text the user asked for explicitly; editing it away drops the exception. */
  const [submitted, setSubmitted] = useState('');
  const onApplyRef = useRef(onApply);
  onApplyRef.current = onApply;
  const termRef = useRef(term);

  const apply = useCallback((next: string) => {
    if (termRef.current === next) return;
    termRef.current = next;
    setTerm(next);
    onApplyRef.current?.();
  }, []);

  const trimmed = text.trim();
  const wanted = searchLength(trimmed) >= minLength || trimmed === submitted ? trimmed : '';
  useEffect(() => {
    if (wanted === term) return;
    const timer = window.setTimeout(() => apply(wanted), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [wanted, term, apply]);

  /** Sets the box and searches at once (clear filters, show a given record). */
  const set = useCallback((value: string) => {
    setText(value);
    setSubmitted(value.trim());
    apply(value.trim());
  }, [apply]);

  return {
    text,
    setText,
    /** The applied search; `''` = none. */
    term,
    /** True while the text on screen has not been applied yet. */
    pending: wanted !== term,
    /** Searches for the current text at once, however short (Enter). */
    submit: () => set(text),
    set,
  };
}
