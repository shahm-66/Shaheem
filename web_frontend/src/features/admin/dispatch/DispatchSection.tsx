import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState } from '@/shared/components/ui';

/**
 * One Distribution Center column: title, compact count badge, divider, then the orders or a one-line
 * empty state. Presentation only; the lists come from application/dispatchQueues.ts.
 */
export function DispatchSection({ title, icon, count, emptyText, children }: {
  title: string;
  icon: ReactNode;
  count: number;
  emptyText: string;
  children: ReactNode;
}) {
  return (
    <Card className="flex h-full flex-col" role="region" aria-label={title}>
      <CardHeader title={title} icon={icon} actions={<Badge tone={count ? 'primary' : 'neutral'}>{count}</Badge>} />
      {count === 0 ? (
        <EmptyState compact icon={<Inbox className="h-4 w-4" />} title={emptyText} />
      ) : (
        <ul className="divide-y divide-cream-dark">{children}</ul>
      )}
    </Card>
  );
}
