import { Children, cloneElement, isValidElement, Fragment, type ReactElement, type ReactNode, type CSSProperties } from 'react';
import { cn } from '@/shared/lib/cn';
import { InfoTooltip } from './InfoTooltip';
import { TableActionsHelp, type ActionLegendItem } from './TableActionsHelp';

export const ACTIONS_HEADER = 'الإجراءات';
export type { ActionLegendItem };

/**
 * The one admin table standard (Master Prompt §13): labelled headers, a visible separator
 * between every column (RTL-safe logical borders), exactly two alternating row colours, and
 * an «الإجراءات» header whose help icon explains only the icons this table uses.
 * With `legendTitle` that help moves to one ⓘ in a toolbar above the table (next to `toolbar`,
 * e.g. a result count, which is shown even without a legend) and the header stays plain; the parent Card must then not clip overflow.
 * Rows are passed as children so each feature keeps its own cells; put actions in `<RowActions>`.
 */
export function DataTable({
  headers,
  actionsLegend,
  legendTitle,
  toolbar,
  minWidth = 760,
  children,
}: {
  /** Column labels, excluding the actions column (added when `actionsLegend` is set). */
  headers: ReactNode[];
  actionsLegend?: ActionLegendItem[];
  /** Heading of the toolbar legend, e.g. «شرح إجراءات التجار». */
  legendTitle?: string;
  toolbar?: ReactNode;
  minWidth?: number;
  children: ReactNode;
}) {
  const inToolbar = !!(legendTitle && actionsLegend);
  const region = (
    <div className={cn('responsive-table relative min-w-0 max-w-full overflow-x-auto', (inToolbar || !!toolbar) && 'rounded-b-2xl')} role="region" aria-label="جدول البيانات" tabIndex={0}>
      <table
        className="w-full text-sm [&_td:first-child]:border-s-0 [&_td]:border-s [&_td]:border-cream-deep [&_th:first-child]:border-s-0 [&_th]:border-s [&_th]:border-cream-deep"
        role="table"
        style={{ '--table-min-width': `${minWidth}px` } as CSSProperties}
      >
        <thead className="bg-cream-dark/70 text-xs text-ink-soft">
          <tr>
            {headers.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-4 py-3 text-start font-bold">{h}</th>
            ))}
            {actionsLegend && (
              <th scope="col" className="w-px whitespace-nowrap px-3 py-3 text-start font-bold">
                {inToolbar ? ACTIONS_HEADER : (
                <span className="inline-flex items-center gap-1">
                  {ACTIONS_HEADER}
                  <InfoTooltip
                    icon="alert"
                    align="end"
                    label="شرح أيقونات الإجراءات"
                    text={
                      <span className="block space-y-1.5">
                        {actionsLegend.map((a) => (
                          <span key={a.label} className="flex items-center gap-2">
                            <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{a.icon}</span>
                            {a.label}
                          </span>
                        ))}
                      </span>
                    }
                  />
                </span>
                )}
              </th>
            )}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-cream-deep [&>tr:nth-child(even)]:bg-cream/60 [&>tr:nth-child(odd)]:bg-white">{labelRows(children, headers)}</tbody>
      </table>
    </div>
  );
  if (!inToolbar && !toolbar) return region;
  return (
    <>
      <div className="relative flex min-h-12 items-center justify-between gap-2 border-b border-cream-deep px-4 py-1">
        <div className="min-w-0 text-sm text-ink-muted">{toolbar}</div>
        {inToolbar && <TableActionsHelp title={legendTitle!} items={actionsLegend!} />}
      </div>
      {region}
    </>
  );
}

/** The actions cell: icon buttons only. */
export function RowActions({ children, mobileLabel = ACTIONS_HEADER }: { children: ReactNode; mobileLabel?: ReactNode }) {
  return (
    <td role="cell" className="row-actions w-px whitespace-nowrap px-3 py-2">
      <span className="table-mobile-label">{mobileLabel}</span>
      <div className="flex items-center justify-start gap-1">{children}</div>
    </td>
  );
}

/** One row tree, one set of handlers: only the presentation changes on phones. */
function labelRows(rows: ReactNode, headers: ReactNode[]): ReactNode {
  return Children.map(rows, (row) => {
    if (!isValidElement(row)) return row;
    const element = row as ReactElement<{ children?: ReactNode }>;
    if (row.type === Fragment) return cloneElement(element, {}, labelRows(element.props.children, headers));
    if (row.type !== 'tr') return row;
    return cloneElement(element, { role: 'row' } as object, Children.map(element.props.children, (cell, index) => {
      if (!isValidElement(cell)) return cell;
      if (cell.type === RowActions) return cell;
      if (cell.type !== 'td') return cell;
      const td = cell as ReactElement<{ children?: ReactNode; colSpan?: number }>;
      return cloneElement(td, { role: 'cell' } as object, <>
        {!td.props.colSpan && <span className="table-mobile-label">{headers[index]}</span>}
        <div className="table-cell-content">{td.props.children}</div>
      </>);
    }));
  });
}
