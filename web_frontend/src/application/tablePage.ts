/** D-A119: the most rows any live table response carries. */
export const TABLE_PAGE_SIZE = 10;

export interface TablePage<T> {
  items: T[];
  /** Number of database rows returned on this page. */
  returnedCount: number;
  /** Number of rows matching the whole query. */
  total: number;
  page: number;
  pageSize: number;
}
