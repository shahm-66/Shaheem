// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { useSession } from '@/app/session';
import { DashboardPage } from '@/features/admin/dashboard/DashboardPage';
import { DispatchPage } from '@/features/admin/dispatch/DispatchPage';
import { MerchantPortal } from '@/features/merchant/MerchantPortal';
import { ORDER_GROUP_LABEL } from '@/domain/orderStatus';

/** The count badge in a Distribution Center column header. */
const sectionCount = (title: string) => Number(within(screen.getByRole('region', { name: title })).getAllByText(/^\d+$/)[0].textContent);

/** The value printed under a StatCard label (the label <p> is followed by the value <p>). */
const statValue = (label: string) => screen.getByText(label, { selector: 'p' }).nextSibling?.textContent;

beforeEach(() => useAppStore.getState().resetDemo());

describe('status labels and counts match across admin pages (issue 2)', () => {
  it('the distribution center columns count the same orders as the dashboard', () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    const dash = render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    const [waiting, needsAdmin, offered] = [ORDER_GROUP_LABEL.pending_dispatch, ORDER_GROUP_LABEL.needs_admin, ORDER_GROUP_LABEL.offered].map((l) => Number(statValue(l)));
    dash.unmount();
    expect(needsAdmin).toBe(1); // the seeded failed-dispatch order
    render(<MemoryRouter><DispatchPage /></MemoryRouter>);
    expect(sectionCount('العروض القائمة')).toBe(offered);
    // Owner 2026-12-08: orders not offered yet sit with the expired ones under «بحاجة لتدخل الإدارة».
    expect(sectionCount('بحاجة لتدخل الإدارة')).toBe(needsAdmin + waiting);
  });
});

describe('merchant «التوصيلات النشطة» only counts orders with a captain (issue 3)', () => {
  it('a merchant whose only open order has no captain sees it under «بانتظار كابتن»', () => {
    useSession.getState().signIn({ role: 'merchant', id: 'm-hail' }); // seed: one failed-dispatch order, no active delivery
    render(<MemoryRouter><MerchantPortal /></MemoryRouter>);
    expect(screen.getByText('التوصيلات النشطة (0)')).toBeInTheDocument();
    expect(screen.getByText('بانتظار كابتن (1)')).toBeInTheDocument();
  });

  it('the seeded delivery with a captain stays active', () => {
    useSession.getState().signIn({ role: 'merchant', id: 'm-sanabel' });
    render(<MemoryRouter><MerchantPortal /></MemoryRouter>);
    expect(screen.getByText('التوصيلات النشطة (1)')).toBeInTheDocument();
    expect(screen.queryByText(/بانتظار كابتن \(/)).not.toBeInTheDocument();
  });
});
