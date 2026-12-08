import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRead, AdminReadFailure } from '@/application/adminMerchants';
import { useBackend } from '@/app/backend';

export type AdminReadState<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'failed'; failure: AdminReadFailure };

/**
 * One server read with loading / loaded / failed states and a retry. `key` re-runs it; answers that
 * arrive after the key changed or the screen closed are dropped. A refused session ends the backend
 * session, so the real Admin guard returns to `/login`.
 */
export function useAdminRead<T>(read: () => Promise<AdminRead<T>>, key: string) {
  const backend = useBackend();
  const [state, setState] = useState<AdminReadState<T>>({ status: 'loading' });
  const generation = useRef(0);
  const readRef = useRef(read);
  readRef.current = read;

  const load = useCallback((quiet = false) => {
    const mine = ++generation.current;
    if (!quiet) setState({ status: 'loading' });
    void readRef.current().then((out) => {
      if (mine !== generation.current) return;
      if (!out.ok && out.failure.kind === 'session') void backend?.client.signOut();
      setState(out.ok ? { status: 'ok', value: out.value } : { status: 'failed', failure: out.failure });
    });
  }, [backend]);

  useEffect(() => {
    load();
    return () => { generation.current++; };
  }, [key, load]);

  /** Re-reads; `quiet` keeps the current value on screen until the answer arrives. */
  return { state, reload: load };
}
