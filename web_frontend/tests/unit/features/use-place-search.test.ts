// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlaceSearch } from '@/features/merchant/location/usePlaceSearch';
import type { PlaceSearcher } from '@/infrastructure/placeSearch';

describe('usePlaceSearch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('waits for an enabled query of at least two characters and debounces edits', async () => {
    const searcher = vi.fn<PlaceSearcher>().mockResolvedValue([]);
    const { result, rerender } = renderHook(
      ({ query, enabled }) => usePlaceSearch(query, enabled, false, searcher),
      { initialProps: { query: 'Amman', enabled: false } },
    );
    await act(() => vi.advanceTimersByTimeAsync(350));
    rerender({ query: ' A ', enabled: true });
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(result.current).toEqual({ status: 'idle' });
    expect(searcher).not.toHaveBeenCalled();

    rerender({ query: 'Am', enabled: true });
    await act(() => vi.advanceTimersByTimeAsync(349));
    rerender({ query: ' Amman ', enabled: true });
    await act(() => vi.advanceTimersByTimeAsync(349));
    expect(searcher).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(searcher).toHaveBeenCalledExactlyOnceWith('Amman', expect.any(AbortSignal), { bounded: false });
    expect(result.current).toEqual({ status: 'done', results: [] });
  });

  it('aborts replaced searches and ignores a late response even if the provider ignores cancellation', async () => {
    let resolveFirst!: (results: []) => void;
    const first = new Promise<[]>((resolve) => {
      resolveFirst = resolve;
    });
    const searcher = vi.fn<PlaceSearcher>().mockReturnValueOnce(first).mockResolvedValueOnce([]);
    const { result, rerender, unmount } = renderHook(
      ({ query }) => usePlaceSearch(query, true, true, searcher),
      { initialProps: { query: 'Amman' } },
    );

    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(result.current).toEqual({ status: 'loading' });
    rerender({ query: 'Irbid' });
    expect(searcher.mock.calls[0][1]?.aborted).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(350));

    const latestState = result.current;
    expect(latestState).toEqual({ status: 'done', results: [] });
    await act(async () => resolveFirst([]));
    expect(result.current).toBe(latestState);

    unmount();
    expect(searcher.mock.calls[1][1]?.aborted).toBe(true);
  });

  it('reports an active provider failure and returns to idle when disabled', async () => {
    const searcher = vi.fn<PlaceSearcher>().mockRejectedValue(new Error('Provider unavailable'));
    const { result, rerender } = renderHook(
      ({ enabled }) => usePlaceSearch('Amman', enabled, true, searcher),
      { initialProps: { enabled: true } },
    );

    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(result.current).toEqual({ status: 'error' });
    rerender({ enabled: false });
    expect(result.current).toEqual({ status: 'idle' });
  });
});
