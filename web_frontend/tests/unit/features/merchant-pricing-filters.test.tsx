// @vitest-environment jsdom
// «عدد المناطق المسعّرة» filters on the pricing landing page (ported from origin/Omar-Shaheem a376dd1,
// 2026-12-06 selective integration; the copy-dialog cases from the same file were not ported).
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { COUNT_RANGE_ERROR } from '@/application/merchantPricingFilters';
import { MerchantPricingPage } from '@/features/admin/merchant-pricing/MerchantPricingPage';

beforeEach(() => useAppStore.getState().resetDemo());

describe('priced-zone filters', () => {
  const renderPage = () => render(<MemoryRouter><MerchantPricingPage /></MemoryRouter>);

  it('starts empty (no contradictory defaults); min > max shows an inline error and is not applied', async () => {
    renderPage();
    const group = screen.getByRole('group', { name: 'عدد المناطق المسعّرة' });
    const [from, to] = within(group).getAllByRole('textbox');
    expect(from).toHaveValue('');
    expect(to).toHaveValue('');
    const all = screen.getAllByRole('listitem').length;
    await userEvent.type(from, '5');
    await userEvent.type(to, '1');
    const error = within(group).getByText(COUNT_RANGE_ERROR);
    expect(from).toHaveAttribute('aria-describedby', error.id);
    expect(screen.getAllByRole('listitem')).toHaveLength(all); // invalid range ignored, list not emptied
  });

  it('مسح الفلاتر clears area, both bounds and the error but keeps the name search', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText('بحث عن تاجر'), 'م');
    await userEvent.selectOptions(screen.getByLabelText('له سعر في منطقة'), 'a-khalda');
    const group = screen.getByRole('group', { name: 'عدد المناطق المسعّرة' });
    const [from, to] = within(group).getAllByRole('textbox');
    await userEvent.type(from, '5');
    await userEvent.type(to, '1');
    await userEvent.click(screen.getByRole('button', { name: 'مسح الفلاتر' }));
    expect(screen.getByLabelText('له سعر في منطقة')).toHaveValue('');
    expect(from).toHaveValue('');
    expect(to).toHaveValue('');
    expect(within(group).queryByText(COUNT_RANGE_ERROR)).not.toBeInTheDocument();
    expect(screen.getByLabelText('بحث عن تاجر')).toHaveValue('م');
  });
});
