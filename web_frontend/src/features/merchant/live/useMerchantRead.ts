import { useCallback, useEffect, useRef, useState } from 'react';
import type { MerchantReadFailure, MerchantReadOutcome } from '@/application/merchantPortal';

export type MerchantRead<T> =
  | { status: 'loading' }
  | { status: 'ok'; value: T }
  | { status: 'failed'; failure: MerchantReadFailure };

/**
 * One server read with distinct loading / loaded / failed states and a retry. `key` re-runs the
 * read (for example the signed-in Merchant's id), so a new Merchant never sees the previous one's
 * data; answers that arrive after the key changed or the screen closed are dropped, and `read` gets a signal that cancels
 * such a request on its way. `page` is for paged
 * lists: a new page of the same key keeps the current rows on screen until the answer arrives (`busy`).
 */
export function useMerchantRead<T>(read: (signal: AbortSignal) => Promise<MerchantReadOutcome<T>>, key: string, page = 1) {
  const [state, setState] = useState<MerchantRead<T>>({ status: 'loading' });
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const lastKey = useRef<string | null>(null);
  const loaded = useRef(false);
  const readRef = useRef(read);
  readRef.current = read;

  const load = useCallback((quiet = false) => {
    const mine = ++generation.current;
    controller.current?.abort();
    controller.current = new AbortController();
    setBusy(true);
    if (!quiet) setState({ status: 'loading' });
    void readRef.current(controller.current.signal).then((out) => {
      if (mine !== generation.current) return;
      loaded.current = out.ok;
      setBusy(false);
      setState(out.ok ? { status: 'ok', value: out.value } : { status: 'failed', failure: out.failure });
    });
  }, []);

  useEffect(() => {
    load(loaded.current && lastKey.current === key);
    lastKey.current = key;
    return () => { generation.current++; controller.current?.abort(); };
  }, [key, page, load]);

  const reload = useCallback(() => load(), [load]);
  return { state, busy, reload };
}
