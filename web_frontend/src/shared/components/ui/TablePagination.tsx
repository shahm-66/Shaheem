import { Button } from './Button';

interface TablePaginationProps {
  label: string;
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export function TablePagination({ label, page, total, pageSize, onPageChange }: TablePaginationProps) {
  const last = Math.ceil(total / pageSize);
  if (last <= 1) return null;

  const numbers = last <= 7 ? Array.from({ length: last }, (_, index) => index + 1)
    : [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, last])]
      .filter((number) => number >= 1 && number <= last)
      .sort((a, b) => a - b);

  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-2 border-t border-cream-deep px-4 py-3 text-sm">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>السابق</Button>
      {numbers.map((number, index) => (
        <span key={number} className="flex items-center gap-2">
          {index > 0 && number - numbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
          <Button size="sm" variant={page === number ? 'primary' : 'outline'} aria-label={`صفحة ${number}`}
            aria-current={page === number ? 'page' : undefined} onClick={() => onPageChange(number)}>
            {number}
          </Button>
        </span>
      ))}
      <Button size="sm" variant="outline" disabled={page >= last} onClick={() => onPageChange(page + 1)}>التالي</Button>
    </nav>
  );
}
