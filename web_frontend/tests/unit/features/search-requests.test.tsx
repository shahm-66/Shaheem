// @vitest-environment jsdom
// How many reads a search box causes (2026-12-13): nothing on focus or for short text in a search-only
// field, one after typing stops, one for clearing a directory, and a cancelled request for every late one.
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendForTests } from '@/app/backend';
import type { AdminMerchantView, AdminRead, DirectoryPage, DirectoryQuery } from '@/application/adminMerchants';
import { MerchantCombobox } from '@/features/admin/external-delivery/MerchantCombobox';
import { LiveCaptainsPage } from '@/features/admin/live/captains/LiveCaptainsPage';
import { LiveCopyPricingDialog } from '@/features/admin/live/merchants/LiveCopyPricingDialog';
import { OrderableAreaPicker } from '@/features/admin/external-delivery/OrderableAreaPicker';
import { SEARCH_DELAY_MS, searchLength, useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { ADMIN_USER, fakeSession, unusedAdminCaptains, unusedAdminMerchants, wiring } from './backendFakes';

const branch = (n: number, storeName: string): AdminMerchantView => ({
  merchantId: `m-${n}`, userId: `u-${n}`, username: `branch.${n}`, storeName, category: 'restaurant', categoryCode: 'restaurant',
  categoryLabel: 'مطاعم', categorySelectable: true, phone: '0790000111', active: true, loginActive: true,
  pickup: { areaId: 'p', governorateId: 'g', lat: 31.97, lng: 35.91, active: true }, pickupAreaLabel: 'خلدا', pickupGovernorateName: 'عمّان',
  orderCount: 0, openOrderCount: 0, createdAt: 0, updatedAt: '2026-12-08T18:00:00Z',
});
const page = (items: AdminMerchantView[]): AdminRead<DirectoryPage> => ({ ok: true, value: { items, returnedCount: items.length, allMerchants: 3, provisioningEnabled: true, page: 1, pageSize: 10, total: items.length } });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); setBackendForTests(null); vi.useRealTimers(); });

const withDirectory = () => {
  const directory = vi.fn(async (_q: DirectoryQuery, _signal?: AbortSignal) => page([branch(1, 'مطعم الأول'), branch(2, 'مطعم الثاني')]));
  setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminMerchants: { ...unusedAdminMerchants, directory } }));
  return directory;
};

describe('useSearchTerm', () => {
  it('counts letters, not spaces, diacritics or tatweel', () => {
    expect(['', '  ', ' م ', 'مَ', 'مـ', 'مط', ' ab '].map(searchLength)).toEqual([0, 0, 1, 1, 1, 2, 2]);
  });

  it('applies once after typing stops, tells the caller, and ignores spaces around the text', async () => {
    const onApply = vi.fn();
    const { result } = renderHook(() => useSearchTerm({ onApply }));
    for (const text of ['م', 'مط', 'مطع', 'مطعم']) { act(() => result.current.setText(text)); await wait(100); }
    expect(onApply).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(true);
    await wait(SEARCH_DELAY_MS);
    expect(result.current.term).toBe('مطعم');
    act(() => result.current.setText(' مطعم '));
    await wait(SEARCH_DELAY_MS);
    expect(onApply).toHaveBeenCalledTimes(1);
    act(() => result.current.set(''));
    expect(result.current.term).toBe('');
    expect(onApply).toHaveBeenCalledTimes(2);
  });
});

describe('the branch search of an external order', () => {
  const open = (chosen: AdminMerchantView | null = null) => {
    const directory = withDirectory();
    const onChoose = vi.fn();
    render(<MerchantCombobox merchant={chosen} onChoose={onChoose} />);
    return { directory, onChoose, box: screen.getByRole('combobox', { name: /التاجر/ }) };
  };

  it('sends nothing on mount, focus, an empty text or one letter', async () => {
    const { directory, box } = open();
    fireEvent.focus(box);
    expect(screen.getByText('اكتب حرفين على الأقل للبحث عن تاجر.')).toBeInTheDocument();
    for (const text of ['م', ' م ', '']) { type(box, text); await wait(1000); }
    expect(directory).not.toHaveBeenCalled();
  });

  it('sends one request for a fast typed text, and Enter sends a short one at once', async () => {
    const { directory, box } = open();
    for (const text of ['م', 'مط', 'مطع', 'مطعم']) { type(box, text); await wait(50); }
    await wait(SEARCH_DELAY_MS);
    expect(directory.mock.calls.map(([q]) => q.q)).toEqual(['مطعم']);
    // The same text again, or focusing again, asks nothing new.
    type(box, 'مطعم ');
    await wait(1000);
    fireEvent.blur(box);
    fireEvent.focus(box);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(directory).toHaveBeenCalledTimes(1);
    type(box, 'م');
    await wait(1000);
    expect(directory).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('option')).toHaveLength(0); // the old results do not answer the new text
    fireEvent.keyDown(box, { key: 'Enter' });
    await wait(0);
    expect(directory.mock.calls.map(([q]) => q.q)).toEqual(['مطعم', 'م']);
  });

  it('cancels a request whose text changed and never shows its late answer', async () => {
    const { directory, box } = open();
    let late!: (r: AdminRead<DirectoryPage>) => void;
    directory.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    type(box, 'قديم');
    await wait(SEARCH_DELAY_MS);
    expect(directory.mock.calls[0][1]?.aborted).toBe(false);
    type(box, 'جديد');
    await wait(SEARCH_DELAY_MS);
    expect(directory.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () => late(page([branch(9, 'نتيجة قديمة')])));
    expect(screen.queryByText('نتيجة قديمة')).toBeNull();
    expect(screen.getByText('مطعم الأول')).toBeInTheDocument();
  });

  it('keeps the chosen branch while searching, restores its name on leaving, and asks nothing after a choice', async () => {
    const { directory, onChoose, box } = open(branch(1, 'مطعم الأول'));
    expect(box).toHaveValue('مطعم الأول');
    fireEvent.focus(box);
    type(box, 'حلويات');
    await wait(SEARCH_DELAY_MS);
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(box).toHaveValue('مطعم الأول');
    type(box, 'الثاني');
    await wait(SEARCH_DELAY_MS);
    fireEvent.click(screen.getByRole('option', { name: /مطعم الثاني/ }));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ merchantId: 'm-2' }));
    await wait(2000);
    expect(directory).toHaveBeenCalledTimes(2);
  });
});

it('the copy source search sends nothing on open and keeps the chosen source when the text changes', async () => {
  const directory = withDirectory();
  render(<LiveCopyPricingDialog target={{ merchantId: 'm-1', storeName: 'الهدف' }} open onClose={vi.fn()} onCopied={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  const box = within(dialog).getByRole('searchbox', { name: 'بحث عن التاجر المصدر' });
  await wait(2000);
  type(box, 'م');
  await wait(2000);
  expect(directory).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { key: 'Enter' });
  await wait(0);
  expect(directory).toHaveBeenCalledTimes(1);
  expect(within(dialog).queryByRole('button', { name: /مطعم الأول/ })).toBeNull(); // never the target itself
  fireEvent.click(within(dialog).getByRole('button', { name: /مطعم الثاني/ }));
  type(box, '');
  await wait(2000);
  expect(directory).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByText(/المصدر المختار/)).toHaveTextContent('مطعم الثاني');
  expect(within(dialog).getByRole('button', { name: 'معاينة' })).toBeEnabled();
  // A failed search says so and can be repeated.
  directory.mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
  type(box, 'مطعم');
  await wait(SEARCH_DELAY_MS);
  fireEvent.click(within(dialog).getByRole('button', { name: 'إعادة المحاولة' }));
  await wait(0);
  expect(directory).toHaveBeenCalledTimes(3);
});

describe('directories', () => {
  it('read one first page, return to page 1 for a search, and read once when cleared', async () => {
    const list = vi.fn(async (q: { page: number }, _signal?: AbortSignal) => ({ ok: true as const, value: { items: [], returnedCount: 0, page: q.page, pageSize: 10, total: 40 } }));
    setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminCaptains: { ...unusedAdminCaptains, list } }));
    render(<LiveCaptainsPage />);
    await wait(1000);
    expect(list.mock.calls.map(([q]) => q)).toEqual([{ page: 1 }]);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /3/ }));
    await wait(0);
    const box = screen.getByRole('searchbox', { name: 'بحث عن كابتن' });
    for (const text of ['س', 'سا', 'سام']) { type(box, text); await wait(80); }
    await wait(SEARCH_DELAY_MS);
    type(box, '');
    await wait(SEARCH_DELAY_MS);
    await wait(2000);
    expect(list.mock.calls.map(([q]) => q)).toEqual([{ page: 1 }, { page: 3 }, { page: 1, q: 'سام' }, { page: 1 }]);
  });

  it('a new scope starts from its own first page and cancels the previous one', async () => {
    const orderableAreas = vi.fn((_id: string, _q: { q?: string; page: number }, _signal?: AbortSignal) => new Promise<never>(() => undefined));
    setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminMerchants: { ...unusedAdminMerchants, orderableAreas } }));
    const view = render(<OrderableAreaPicker key="a" merchantId="a" selected={null} onChoose={vi.fn()} />);
    await wait(0);
    view.rerender(<OrderableAreaPicker key="b" merchantId="b" selected={null} onChoose={vi.fn()} />);
    await wait(1000);
    expect(orderableAreas.mock.calls.map(([id, q]) => [id, q.page])).toEqual([['a', 1], ['b', 1]]);
    expect(orderableAreas.mock.calls[0][2]?.aborted).toBe(true);
    expect(orderableAreas.mock.calls[1][2]?.aborted).toBe(false);
    view.unmount();
    expect(orderableAreas.mock.calls[1][2]?.aborted).toBe(true);
  });
});
