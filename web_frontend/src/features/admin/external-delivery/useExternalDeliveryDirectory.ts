import { useCallback, useEffect, useRef, useState } from 'react';
import type { DirectoryFailure, ExternalDeliveryDirectoryPort, ExternalDestinationOption, ExternalMerchantOption } from '@/application/externalDelivery';

/** One server read. `unconnected` = no port (API not configured): never replaced by demo data. */
export type DirectoryLoad<T> =
  | { status: 'unconnected' }
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'failed'; failure: DirectoryFailure };

/**
 * Reads real Merchants once, and the chosen Merchant's destinations whenever the choice changes.
 * An answer that arrives after the choice moved on is dropped, so a slow read can never show one
 * Merchant's destinations under another.
 */
export function useExternalDeliveryDirectory(port: ExternalDeliveryDirectoryPort | null, merchantId: string) {
  const [merchants, setMerchants] = useState<DirectoryLoad<ExternalMerchantOption[]>>(port ? { status: 'loading' } : { status: 'unconnected' });
  const [destinations, setDestinations] = useState<DirectoryLoad<ExternalDestinationOption[]>>(port ? { status: 'idle' } : { status: 'unconnected' });
  const merchantsRun = useRef(0);
  const destinationsRun = useRef(0);

  const loadMerchants = useCallback(async () => {
    if (!port) return setMerchants({ status: 'unconnected' });
    const run = ++merchantsRun.current;
    setMerchants({ status: 'loading' });
    const result = await port.merchants();
    if (run !== merchantsRun.current) return;
    setMerchants(result.ok ? { status: 'ready', value: result.value } : { status: 'failed', failure: result.failure });
  }, [port]);

  const loadDestinations = useCallback(async () => {
    const run = ++destinationsRun.current;
    if (!port) return setDestinations({ status: 'unconnected' });
    if (!merchantId) return setDestinations({ status: 'idle' });
    setDestinations({ status: 'loading' });
    const result = await port.destinations(merchantId);
    if (run !== destinationsRun.current) return;
    setDestinations(result.ok ? { status: 'ready', value: result.value } : { status: 'failed', failure: result.failure });
  }, [port, merchantId]);

  useEffect(() => {
    void loadMerchants();
    return () => { merchantsRun.current++; };
  }, [loadMerchants]);

  useEffect(() => {
    void loadDestinations();
    return () => { destinationsRun.current++; };
  }, [loadDestinations]);

  return { merchants, destinations, reloadMerchants: loadMerchants, reloadDestinations: loadDestinations };
}
