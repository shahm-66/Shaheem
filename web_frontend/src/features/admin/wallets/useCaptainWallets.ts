import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptainWalletPort, CaptainWalletRow, WalletFailure, WalletOperationResult } from '@/application/captainWallets';

export type WalletListState =
  | { status: 'loading' }
  | { status: 'ready'; rows: CaptainWalletRow[] }
  | { status: 'failed'; failure: WalletFailure };

/**
 * The wallet table's data, always read from the server. After a recharge or debit the row takes the
 * balance the server returned, then the list is reloaded — the browser never computes a balance.
 */
export function useCaptainWallets(port: CaptainWalletPort) {
  const [state, setState] = useState<WalletListState>({ status: 'loading' });
  const live = useRef(true);

  const reload = useCallback(async () => {
    const out = await port.list();
    if (!live.current) return;
    setState(out.ok ? { status: 'ready', rows: out.value } : { status: 'failed', failure: out.failure });
  }, [port]);

  useEffect(() => {
    live.current = true;
    void reload();
    return () => { live.current = false; };
  }, [reload]);

  const applied = useCallback((captainUserId: string, result: WalletOperationResult) => {
    setState((s) => (s.status === 'ready' ? { status: 'ready', rows: s.rows.map((r) => (r.captainUserId === captainUserId ? { ...r, balanceFils: result.balanceAfterFils } : r)) } : s));
    void reload();
  }, [reload]);

  return { state, reload, applied };
}
