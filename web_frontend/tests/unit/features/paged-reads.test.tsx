// @vitest-environment jsdom
// The read hooks behind the paged live tables (D-A119): what stays on screen while a page loads, which
// answers are dropped, and when the page is pulled back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { setBackendForTests } from '@/app/backend';
import type { AdminRead } from '@/application/adminMerchants';
import type { MerchantReadOutcome } from '@/application/merchantPortal';
import { useAdminRead } from '@/features/admin/live/merchants/useAdminRead';
import { useMerchantRead } from '@/features/merchant/live/useMerchantRead';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { ADMIN_USER, fakeSession, wiring } from './backendFakes';

/** Reads answered by hand, in any order. */
function answers() {
  const pending: Array<(value: string) => void> = [];
  return {
    read: () => new Promise<AdminRead<string> & MerchantReadOutcome<string>>((done) => pending.push((value) => done({ ok: true, value }))),
    answer: (index: number, value: string) => act(async () => pending[index](value)),
    count: () => pending.length,
  };
}
const loaded = (value: string) => ({ status: 'ok', value });

beforeEach(() => setBackendForTests(wiring({ client: fakeSession(ADMIN_USER) })));
afterEach(() => setBackendForTests(null));

describe('useAdminRead with a scope', () => {
  const mount = (a: ReturnType<typeof answers>) =>
    renderHook(({ key, scope }: { key: string; scope?: string }) => useAdminRead<string>(a.read, key, scope), { initialProps: { key: 'm1:1', scope: 'm1' } as { key: string; scope?: string } });

  it('keeps the rows while another page loads, and drops an older answer', async () => {
    const a = answers();
    const h = mount(a);
    await a.answer(0, 'page 1');
    h.rerender({ key: 'm1:2', scope: 'm1' });
    expect(h.result.current).toMatchObject({ state: loaded('page 1'), busy: true });
    h.rerender({ key: 'm1:3', scope: 'm1' });
    await a.answer(2, 'page 3');
    await a.answer(1, 'page 2');
    expect(h.result.current).toMatchObject({ state: loaded('page 3'), busy: false });
  });

  it('never shows one scope under another', async () => {
    const a = answers();
    const h = mount(a);
    await a.answer(0, 'branch 1');
    h.rerender({ key: 'm2:1', scope: 'm2' });
    expect(h.result.current.state).toEqual({ status: 'loading' });
  });

  it('a confirmed change during a page change re-reads the new page instead of losing it', async () => {
    const a = answers();
    const h = mount(a);
    await a.answer(0, 'page 1');
    h.rerender({ key: 'm1:2', scope: 'm1' });
    act(() => h.result.current.update((v) => `${v}*`));
    expect(h.result.current.state).toEqual(loaded('page 1*'));
    expect(a.count()).toBe(3);
    await a.answer(1, 'page 2 before the change');
    expect(h.result.current.state).toEqual(loaded('page 1*'));
    await a.answer(2, 'page 2');
    expect(h.result.current).toMatchObject({ state: loaded('page 2'), busy: false });
  });
});

describe('useMerchantRead with a page', () => {
  it('keeps the rows for a new page of the same Merchant only', async () => {
    const a = answers();
    const h = renderHook(({ key, page }) => useMerchantRead<string>(a.read, key, page), { initialProps: { key: 'u1', page: 1 } });
    await a.answer(0, 'page 1');
    h.rerender({ key: 'u1', page: 2 });
    expect(h.result.current).toMatchObject({ state: loaded('page 1'), busy: true });
    await a.answer(1, 'page 2');
    h.rerender({ key: 'u2', page: 2 });
    expect(h.result.current.state).toEqual({ status: 'loading' });
  });
});

describe('usePageClamp', () => {
  const clamp = (data: { page: number; pageSize: number; total: number } | null, page: number) => {
    const setPage = vi.fn();
    renderHook(() => usePageClamp(data, page, setPage));
    return setPage.mock.calls;
  };
  it('returns to the last page that exists, judging only by the answer for the page asked for', () => {
    expect(clamp({ page: 4, pageSize: 10, total: 21 }, 4)).toEqual([[3]]);
    expect(clamp({ page: 2, pageSize: 10, total: 0 }, 2)).toEqual([[1]]);
    expect(clamp({ page: 1, pageSize: 10, total: 5 }, 2)).toEqual([]);
    expect(clamp(null, 3)).toEqual([]);
  });
});
