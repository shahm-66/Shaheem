import type { ApiResult } from './transport';

/**
 * Shares one request between identical reads that are in flight at the same moment. It is not a cache:
 * an answer is never kept for a later read. A caller that cancels gets `aborted` at once, and the request
 * itself is cancelled only when nobody is waiting for it any more.
 */
export function createReadCoalescer() {
  interface Shared { waiting: number; controller: AbortController; result: Promise<ApiResult> }
  const inFlight = new Map<string, Shared>();
  const aborted: ApiResult = { ok: false, failure: { kind: 'aborted' } };

  return {
    /** Joins the read already in flight for `key`, or starts one. */
    read(key: string, signal: AbortSignal | undefined, start: (signal: AbortSignal) => Promise<ApiResult>): Promise<ApiResult> {
      if (signal?.aborted) return Promise.resolve(aborted);
      let shared = inFlight.get(key);
      if (!shared) {
        const controller = new AbortController();
        const mine: Shared = { waiting: 0, controller, result: start(controller.signal) };
        shared = mine;
        inFlight.set(key, mine);
        const done = () => { if (inFlight.get(key) === mine) inFlight.delete(key); };
        mine.result.then(done, done);
      }
      const joined = shared;
      joined.waiting += 1;
      if (!signal) return joined.result;
      return new Promise((resolve, reject) => {
        const leave = () => {
          joined.waiting -= 1;
          if (joined.waiting === 0) {
            if (inFlight.get(key) === joined) inFlight.delete(key);
            joined.controller.abort();
          }
          resolve(aborted);
        };
        signal.addEventListener('abort', leave, { once: true });
        joined.result.then(resolve, reject).finally(() => signal.removeEventListener('abort', leave));
      });
    },
    /** After a write or a session change: later reads start their own request and never join an older one. */
    forget() { inFlight.clear(); },
  };
}
