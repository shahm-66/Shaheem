import { useCallback, useRef } from 'react';
import { mayHaveBeenApplied } from '@/application/adminMerchants';

/** A write answer: the shared `AdminWrite`, or a module's write with its own extra refusal kinds. */
type Write<T> = { ok: true; value: T; replayed: boolean } | { ok: false; failure: { kind: string } };

/**
 * Keeps one write's `Idempotency-Key` together with its exact body until the server's answer is known
 * (2026-12-08). A retry after a lost answer, an outage or a still-running request sends the same key
 * and body, so the server replays the first result instead of acting twice. A definitive answer
 * (success or refusal) ends the attempt; the next write gets a new key.
 *
 * Only the call that owns the stored attempt may end it: a late answer for an older attempt (one
 * already replaced by `reset` and a newer write) leaves the newer attempt and its key in place.
 *
 * Bodies may hold a password: they stay in this ref only, for this screen's lifetime, and are cleared
 * by `reset` (completion, cancel, unmount). They are never stored or logged.
 */
export function useWriteAttempt<B>() {
  const pending = useRef<{ key: string; body: B; text: string } | null>(null);

  /** The pending body when an earlier attempt's outcome is still unknown, else null. */
  const unresolved = useCallback((): B | null => pending.current?.body ?? null, []);

  const run = useCallback(async <T, W extends Write<T>>(body: B, send: (body: B, key: string) => Promise<W>): Promise<W> => {
    const text = JSON.stringify(body);
    const attempt = pending.current && pending.current.text === text ? pending.current : { key: crypto.randomUUID(), body, text };
    pending.current = attempt;
    const out = await send(attempt.body, attempt.key);
    if (pending.current === attempt && (out.ok || !mayHaveBeenApplied(out.failure))) pending.current = null;
    return out;
  }, []);

  const reset = useCallback(() => { pending.current = null; }, []);
  return { run, unresolved, reset };
}
