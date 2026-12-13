import { useCallback, useEffect, useRef, useState } from 'react';
import { useBackend, useBackendAdmin } from '@/app/backend';
import { pointKey, type PointAddressFailure, type PointAddressPort } from '@/application/pointAddress';
import type { LatLng } from '@/domain/types';

/** Quiet time after the last tap before the address is asked for, so quick taps cost one lookup. */
export const SETTLE_MS = 400;

export type PointAddressState =
  | { status: 'idle' }
  /** Waiting for taps to settle, or for the answer. */
  | { status: 'loading' }
  | { status: 'found'; address: string }
  /** The provider answered: it has no address for this point. */
  | { status: 'none' }
  | { status: 'failed'; failure: PointAddressFailure }
  /** The form changed around the point before the answer came. The address can be asked for again. */
  | { status: 'stopped' }
  /** No server address service here (the demo portal). */
  | { status: 'unsupported' };

/**
 * The address of the last tapped point, shared by the Merchant pickup and the external-order destination.
 *
 * Only `tapped` and `retry` can ask for an address; rendering, panning and zooming cannot. A newer tap,
 * `cancel`, `stop`, a session change and unmounting each end the earlier lookup, and an answer that still
 * arrives for it is dropped. `onFound` runs once per answer, for the point that is still chosen.
 */
export function usePointAddress(port: PointAddressPort | undefined, onFound?: (point: LatLng, address: string) => void) {
  const [state, setState] = useState<PointAddressState>({ status: 'idle' });
  const found = useRef(onFound);
  found.current = onFound;
  /** The tapped point. Its answer, once known, is reused while the same point stays chosen. */
  const current = useRef<{ point: LatLng; answer?: string | null } | null>(null);
  /** The running lookup: its settle timer and its request. */
  const running = useRef<{ timer?: ReturnType<typeof setTimeout>; controller: AbortController } | null>(null);

  const end = useCallback(() => {
    clearTimeout(running.current?.timer);
    running.current?.controller.abort();
    running.current = null;
  }, []);

  const start = useCallback((delay: number) => {
    const target = current.current;
    if (!target || !port) return;
    end();
    const mine: NonNullable<typeof running.current> = { controller: new AbortController() };
    running.current = mine;
    setState({ status: 'loading' });
    const ask = async () => {
      const result = await port.lookup(target.point, mine.controller.signal).catch(() => ({ ok: false as const, failure: { kind: 'temporary' as const } }));
      if (running.current !== mine) return; // a newer choice won
      running.current = null;
      if (!result.ok) {
        setState(result.failure.kind === 'cancelled' ? { status: 'stopped' } : { status: 'failed', failure: result.failure });
        return;
      }
      target.answer = result.address;
      setState(result.address ? { status: 'found', address: result.address } : { status: 'none' });
      if (result.address) found.current?.(target.point, result.address);
    };
    if (delay) mine.timer = setTimeout(() => void ask(), delay);
    else void ask();
  }, [end, port]);

  /** The Admin tapped `point`. */
  const tapped = useCallback((point: LatLng) => {
    const before = current.current;
    const same = !!before && pointKey(before.point) === pointKey(point);
    if (same && running.current) {
      before.point = point; // the same lookup, for the newest copy of the point
      return;
    }
    current.current = { point, answer: same ? before.answer : undefined };
    if (!port) { setState({ status: 'unsupported' }); return; }
    const held = current.current.answer;
    if (held === undefined) { start(SETTLE_MS); return; }
    setState(held ? { status: 'found', address: held } : { status: 'none' });
    if (held) found.current?.(point, held);
  }, [port, start]);

  /** Asks again for the same point. Does nothing while a lookup runs. */
  const retry = useCallback(() => { if (!running.current) start(0); }, [start]);

  /** The tapped point is no longer the choice: a search result, a clear or a reset replaced it. */
  const cancel = useCallback(() => {
    end();
    current.current = null;
    setState({ status: 'idle' });
  }, [end]);

  /** The point stays, but something it was looked up for changed (e.g. the branch). */
  const stop = useCallback(() => {
    if (!running.current) return;
    end();
    setState({ status: 'stopped' });
  }, [end]);

  /** The field was reset around the point: a running lookup stops, a finished answer is cleared. */
  const reset = useCallback(() => { if (running.current) stop(); else cancel(); }, [stop, cancel]);

  useEffect(() => end, [end]);

  const adminId = useBackendAdmin(useBackend())?.userId;
  useEffect(() => stop, [adminId, stop]);

  return { state, tapped, retry, cancel, stop, reset };
}
