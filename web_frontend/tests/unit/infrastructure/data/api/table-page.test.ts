// The one strict reader of D-A119 pages: ten rows at most, counts that agree, no silently dropped row.
import { describe, expect, it } from 'vitest';
import { parseTablePage } from '@/infrastructure/data/api/tablePage';

const num = (v: unknown) => (typeof v === 'number' ? v : null);
const page = (over: Record<string, unknown> = {}) => ({ items: [1, 2], page: 1, pageSize: 10, returnedCount: 2, total: 12, ...over });

describe('parseTablePage', () => {
  it('reads a page, an empty page beyond the end, and a renamed list', () => {
    expect(parseTablePage(page(), num)).toEqual(page());
    expect(parseTablePage(page({ items: [], page: 9, returnedCount: 0 }), num)).toMatchObject({ items: [], page: 9, total: 12 });
    expect(parseTablePage({ ...page(), items: undefined, rows: [3, 4] }, num, 'rows')?.items).toEqual([3, 4]);
  });

  it.each([
    ['a bare array', [1, 2]], ['null', null], ['more than ten rows', page({ items: Array(11).fill(1), returnedCount: 11, pageSize: 11 })],
    ['a wrong returned count', page({ returnedCount: 1 })], ['a malformed row', page({ items: [1, 'x'] })],
    ['page zero', page({ page: 0 })], ['a negative total', page({ total: -1 })], ['a missing total', page({ total: undefined })],
  ])('refuses %s', (_name, body) => expect(parseTablePage(body, num)).toBeNull());
});
