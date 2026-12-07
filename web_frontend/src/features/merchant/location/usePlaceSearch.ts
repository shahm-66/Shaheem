import { useEffect, useState } from 'react';
import { searchPhotonCandidates, type PlaceCandidate, type PlaceSearcher } from '@/infrastructure/placeSearch';

export type PlaceSearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; results: PlaceCandidate[] }
  | { status: 'error' };

/**
 * Debounced place search (min 2 chars) over one provider (OpenStreetMap by default, Google when the
 * caller passes it); cancels stale requests so results never arrive out of order.
 */
export function usePlaceSearch(query: string, enabled: boolean, bounded = true, searcher: PlaceSearcher = searchPhotonCandidates): PlaceSearchState {
  const [state, setState] = useState<PlaceSearchState>({ status: 'idle' });

  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setState({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState({ status: 'loading' });
      searcher(q, controller.signal, { bounded })
        .then((results) => !controller.signal.aborted && setState({ status: 'done', results }))
        .catch((err: unknown) => {
          if ((err as Error).name !== 'AbortError' && !controller.signal.aborted) setState({ status: 'error' });
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, enabled, bounded, searcher]);

  return state;
}
