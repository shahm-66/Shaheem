import { useEffect } from 'react';

/**
 * Returns to the last page that exists when the answer for `page` says the list is now shorter (a filter
 * elsewhere, a decided request, a cancelled order). Only the answer for the page being asked for counts:
 * an older page still on screen says nothing about it.
 */
export function usePageClamp(data: { page: number; pageSize: number; total: number } | null, page: number, setPage: (page: number) => void) {
  const last = data && data.page === page ? Math.max(1, Math.ceil(data.total / data.pageSize)) : page;
  useEffect(() => {
    if (last < page) setPage(last);
  }, [last, page, setPage]);
}
