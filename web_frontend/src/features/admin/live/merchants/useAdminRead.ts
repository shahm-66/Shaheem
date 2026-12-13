import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRead, AdminReadFailure } from '@/application/adminMerchants';
import { useBackend } from '@/app/backend';

export type AdminReadState<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'failed'; failure: AdminReadFailure };

/**
 * One server read with loading / loaded / failed states and a retry. `key` re-runs it; answers that
 * arrive after the key changed or the screen closed are dropped, and `read` gets a signal that cancels
 * such a request on its way. A refused session ends the backend
 * session, so the real Admin guard returns to `/login`.
 *
 * `scope` is for paged lists: while it stays the same, a new `key` (another page, search or filter) keeps
 * the rows on screen until the answer arrives, so the table, its focus and its search box do not jump.
 * `busy` is true meanwhile. A new scope (another branch or order) always starts from loading.
 */
export function useAdminRead<T>(read: (signal: AbortSignal) => Promise<AdminRead<T>>, key: string, scope?: string) {
  const backend = useBackend();
  const [state, setState] = useState<AdminReadState<T>>({ status: 'loading' });
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const lastScope = useRef<string | undefined>(undefined);
  /** True from a key change until its answer: what is on screen then belongs to the previous key. */
  const changing = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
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
      changing.current = false;
      setBusy(false);
      if (!out.ok && out.failure.kind === 'session') void backend?.client.signOut();
      setState(out.ok ? { status: 'ok', value: out.value } : { status: 'failed', failure: out.failure });
    });
  }, [backend]);

  useEffect(() => {
    changing.current = true;
    load(scope !== undefined && lastScope.current === scope && stateRef.current.status === 'ok');
    lastScope.current = scope;
    return () => { generation.current++; controller.current?.abort(); };
  }, [key, scope, load]);

  /**
   * Puts a server-confirmed change into the value on screen. An older read still in flight is dropped,
   * so it cannot bring the previous value back; with nothing loaded yet, the value is read again. While
   * another page is on its way, that read is restarted instead of dropped.
   */
  const update = useCallback((change: (value: T) => T) => {
    if (stateRef.current.status !== 'ok') return load();
    if (changing.current) load(true);
    else { generation.current++; controller.current?.abort(); setBusy(false); }
    setState((s) => (s.status === 'ok' ? { status: 'ok', value: change(s.value) } : s));
  }, [load]);

  /** `reload(quiet)` re-reads; `quiet` keeps the current value on screen until the answer arrives. */
  return { state, busy, reload: load, update };
}
