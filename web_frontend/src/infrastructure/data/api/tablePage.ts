import { TABLE_PAGE_SIZE, type TablePage } from '@/application/tablePage';

const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/**
 * Strict read of a D-A119 page: ten rows at most, and counts that agree with the payload. One malformed
 * row makes the whole answer off-contract (`null`), so a row never disappears silently. `list` names the
 * array when the endpoint calls it something other than `items`. `total` is counted by a separate query, so a row
 * added in between may briefly make it smaller than the page; that is not an error.
 */
export function parseTablePage<T>(body: unknown, parseRow: (v: unknown) => T | null | undefined, list = 'items'): TablePage<T> | null {
  const d = body as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || !Array.isArray(d[list])) return null;
  const { page, pageSize, total, returnedCount } = d;
  if (!count(page) || page < 1 || !count(pageSize) || pageSize < 1 || pageSize > TABLE_PAGE_SIZE || !count(total) || !count(returnedCount)) return null;
  const items = (d[list] as unknown[]).map(parseRow);
  if (!items.every((r) => r !== null && r !== undefined)) return null;
  return items.length === returnedCount && returnedCount <= pageSize
    ? { items: items as T[], page, pageSize, total, returnedCount }
    : null;
}
