import { useCallback, useEffect, useRef, useState } from 'react';
import type { MerchantReadFailure, MerchantReadOutcome } from '@/application/merchantPortal';

export type MerchantRead<T> =
  | { status: 'loading' }
  | { status: 'ok'; value: T }
  | { status: 'failed'; failure: MerchantReadFailure };

/**
 * One server read with distinct loading / loaded / failed states and a retry. `key` re-runs the
 * read (for example the signed-in Merchant's id), so a new Merchant never sees the previous one's
 * data; answers that arrive after the key changed or the screen closed are dropped.
 */
export function useMerchantRead<T>(read: () => Promise<MerchantReadOutcome<T>>, key: string) {
  const [state, setState] = useState<MerchantRead<T>>({ status: 'loading' });
  const generation = useRef(0);
  const readRef = useRef(read);
  readRef.current = read;

  const load = useCallback(() => {
    const mine = ++generation.current;
    setState({ status: 'loading' });
    void readRef.current().then((out) => {
      if (mine !== generation.current) return;
      setState(out.ok ? { status: 'ok', value: out.value } : { status: 'failed', failure: out.failure });
    });
  }, []);

  useEffect(() => {
    load();
    return () => { generation.current++; };
  }, [key, load]);

  return { state, reload: load };
}
