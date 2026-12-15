// @vitest-environment jsdom
// AreaTreeTable computes each row's usage once (architecture review fix, 2026-12-14): both count cells
// read the same `usageOf` result, and the counts shown are the values it returned.
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { AreaTreeTable } from '@/features/admin/service-areas/AreaTreeTable';
import type { ServiceArea } from '@/domain/types';

const area = (id: string, name: string, parentId?: string): ServiceArea =>
  ({ id, name, governorateId: 'amman', parentId, aliases: [], notes: '', status: 'active' }) as unknown as ServiceArea;

describe('AreaTreeTable usage', () => {
  it('calls usageOf once per rendered row and shows both counts from that call', () => {
    const areas = [area('a1', 'خلدا'), area('s1', 'الحي الشرقي', 'a1'), area('a2', 'الصويفية')];
    const usageOf = vi.fn((id: string) => ({ a1: { merchants: 3, orders: 7 }, s1: { merchants: 1, orders: 2 }, a2: { merchants: 0, orders: 5 } })[id]!);
    render(
      <AreaTreeTable
        areas={areas}
        roots={[areas[0], areas[2]]}
        visibleIds={null}
        usageOf={usageOf}
        onEdit={() => {}}
        onAddSection={() => {}}
        onToggle={() => {}}
      />,
    );
    // Three rows: two areas and the expanded subdivision; one call each.
    expect(usageOf).toHaveBeenCalledTimes(3);
    expect(usageOf.mock.calls.map(([id]) => id).sort()).toEqual(['a1', 'a2', 's1']);
    const row = screen.getAllByText('خلدا')[0].closest('tr')!;
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
    // Each cell carries its column label for the phone card layout.
    expect(cells).toContain('تجار يغطّونها3');
    expect(cells).toContain('طلبات7');
  });
});
