// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { ORDER_TOTAL_ERROR } from '@/domain/orderTotal';

// Leaflet needs a real layout engine: render map children plainly and markers as labelled items.
vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
  FitBounds: () => null,
  InvalidateSize: () => null,
  MapClickHandler: () => null,
}));
vi.mock('react-leaflet', () => ({
  Marker: ({ title, children, draggable }: { title?: string; children?: ReactNode; draggable?: boolean }) => <div data-testid="marker" data-draggable={String(!!draggable)} title={title}>{children}</div>,
  Tooltip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Polygon: () => null,
  useMap: () => ({ setView: () => {}, getZoom: () => 13 }),
}));

const { ServiceAreasPage } = await import('@/features/admin/service-areas/ServiceAreasPage');
const { DashboardPage } = await import('@/features/admin/dashboard/DashboardPage');
const { AdminSettingsPage } = await import('@/features/admin/AdminSettingsPage');
const { RequestCaptainPanel } = await import('@/features/merchant/request-captain/RequestCaptainPanel');

const S = () => useAppStore.getState();
const inRouter = (node: ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

beforeEach(() => S().resetDemo());

describe('5 · Admin has no «دعم شهم» contact page', () => {
  it('the nav and settings carry no support entry', () => {
    inRouter(<AdminSettingsPage />);
    expect(screen.queryByText(/بيانات الدعم/)).not.toBeInTheDocument();
  });
});

describe('6 · «مسار توصيل جديد» is gone from مناطق التوصيل, areas still work', () => {
  it('no route button and no empty routes card; area actions remain', () => {
    inRouter(<ServiceAreasPage />);
    expect(screen.queryByRole('button', { name: /مسار توصيل جديد/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/مسارات التوصيل/)).not.toBeInTheDocument();
<<<<<<< HEAD
=======
    // One header action since D-A107 (2026-12-08): the bundle button; no standalone top-level create.
>>>>>>> origin/merge/yousef-omar
    expect(screen.getByRole('button', { name: 'إضافة حزمة مناطق' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'منطقة جديدة' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^منطقة/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'استيراد مناطق' })).not.toBeInTheDocument();
  });

  it('«إضافة حزمة مناطق» is the only add action (owner 2026-12-02): no «منطقة جديدة», maroon on hover', async () => {
    inRouter(<ServiceAreasPage />);
    expect(screen.queryByRole('button', { name: 'منطقة جديدة' })).not.toBeInTheDocument();
    const bundle = screen.getByRole('button', { name: 'إضافة حزمة مناطق' });
    expect(bundle.parentElement!.querySelectorAll('button')).toHaveLength(1);
    expect(bundle.className).toContain('enabled:hover:bg-primary');
    expect(bundle.className).toContain('enabled:hover:text-white');
    await userEvent.click(bundle);
    expect(screen.getByRole('dialog')).toBeInTheDocument(); // the existing bundle flow opens
  });
});

describe('8 · commission rate and password reset in settings', () => {
  it('a reset shows a one-time password and never the current one', async () => {
    const merchant = S().merchants[0];
    inRouter(<AdminSettingsPage />);
    await userEvent.selectOptions(screen.getByLabelText('الحساب'), merchant.id);
    await userEvent.click(screen.getByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'إعادة تعيين كلمة المرور؟' })).getByRole('button', { name: 'إعادة التعيين' }));
    const handoff = screen.getByRole('dialog', { name: 'كلمة المرور المؤقتة' });
    const temp = handoff.querySelector('code')!.textContent!;
    expect(temp).toMatch(/^[A-Za-z2-9]{10}$/);
    expect(handoff.textContent).not.toContain('demo1234');
    expect(S().authenticate(merchant.username, temp).ok).toBe(true);
  });
});

describe('9 · optional «مجموع الطلب» in طلب كابتن', () => {
  const sanabel = () => S().merchants.find((m) => m.id === 'm-sanabel')!;

  it('is optional, validated on blur, and shown in the review', async () => {
    render(<RequestCaptainPanel merchant={sanabel()} />);
    const total = screen.getByLabelText(/مجموع الطلب/);
    await userEvent.type(total, '-3');
    await userEvent.tab();
    expect(screen.getByText(ORDER_TOTAL_ERROR)).toBeInTheDocument();
    await userEvent.clear(total);
    await userEvent.type(total, '12.5');
    await userEvent.selectOptions(screen.getByLabelText(/منطقة التوصيل/, { selector: 'select' }), 'a-khalda');
    await userEvent.click(screen.getByRole('button', { name: /تأكيد طلب كابتن/ }));
    const review = screen.getByRole('dialog');
    expect(within(review).getByText('مجموع الطلب')).toBeInTheDocument();
    expect(within(review).getByText(/12\.50/)).toBeInTheDocument();
  });
});

describe('A1/A3 · locations are chosen by map tap or search — no draggable pin', () => {
  it('the merchant pickup marker cannot be dragged (there is no customer pin, D-A88)', async () => {
    const { LocationPicker } = await import('@/features/admin/LocationPicker');
    const point = { lat: 31.99, lng: 35.83 };
    render(<LocationPicker value={point} onChange={() => {}} />);
    const markers = screen.getAllByTestId('marker');
    expect(markers.length).toBeGreaterThan(0);
    expect(markers.every((m) => m.getAttribute('data-draggable') === 'false')).toBe(true);
    expect(document.body.textContent).not.toMatch(/اسحب/);
  });
});

describe('Create Merchant form: any non-empty password', () => {
  it('no «6 أحرف» hint; empty is required; a one-letter password is accepted as typed', async () => {
    const { MerchantFormDialog } = await import('@/features/admin/merchants/MerchantFormDialog');
    inRouter(<MerchantFormDialog merchant="new" onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain('6 أحرف');
    await userEvent.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(within(dialog).getByText('كلمة المرور مطلوبة')).toBeInTheDocument();
    const password = within(dialog).getByLabelText(/^كلمة المرور/, { selector: 'input' });
    await userEvent.type(password, ' أ ');
    expect(password).toHaveValue(' أ ');
    expect(within(dialog).queryByText('كلمة المرور مطلوبة')).not.toBeInTheDocument();
  });
});

describe('shared credentials: captain password like merchant, global unique usernames, inline errors', () => {
  it('captain edit form (D-A103: edit only): no password field, never shows the stored password, saves the profile', async () => {
    const { CaptainFormDialog } = await import('@/features/admin/captains/CaptainFormDialog');
    const onClose = vi.fn();
    const captain = S().captains.find((c) => c.id === 'c-ahmad')!;
    inRouter(<CaptainFormDialog captain={captain} onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/^كلمة المرور/, { selector: 'input' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'إنشاء الكابتن' })).not.toBeInTheDocument();
    if (captain.password) expect(dialog.innerHTML).not.toContain(captain.password);
    const name = within(dialog).getByLabelText(/الاسم الكامل/);
    await userEvent.clear(name);
    await userEvent.type(name, 'أحمد المعدّل');
    await userEvent.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(onClose).toHaveBeenCalled();
    expect(S().captains.find((c) => c.id === 'c-ahmad')!.fullName).toBe('أحمد المعدّل');
  });

  it('a username owned by a merchant shows the inline duplicate error on the captain edit form, keeps the value and focuses the field', async () => {
    const { CaptainFormDialog } = await import('@/features/admin/captains/CaptainFormDialog');
    inRouter(<CaptainFormDialog captain={S().captains.find((c) => c.id === 'c-ahmad')!} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    const username = within(dialog).getByLabelText(/^اسم المستخدم/);
    await userEvent.clear(username);
    await userEvent.type(username, 'Merchant1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(within(dialog).getByText('اسم المستخدم مستخدم مسبقاً. اختر اسم مستخدم آخر.')).toBeInTheDocument();
    expect(username).toHaveValue('Merchant1');
    expect(username).toHaveFocus();
    expect(dialog.textContent).not.toContain('مطعم السنابل'); // never names the owner
  });
});

describe('Create Merchant / Captain dialogs (owner 2026-11-27)', () => {
  it('the category select offers exactly the four categories, in order', async () => {
    const { MerchantFormDialog } = await import('@/features/admin/merchants/MerchantFormDialog');
    inRouter(<MerchantFormDialog merchant="new" onClose={() => {}} />);
    const select = within(screen.getByRole('dialog')).getByLabelText(/فئة النشاط التجاري/) as HTMLSelectElement;
    const options = [...select.options].filter((o) => !o.disabled).map((o) => o.textContent);
    expect(options).toEqual(['مطاعم', 'محل حلويات', 'شركات أون لاين', 'صفحات أون لاين']);
  });

  it('sections and a short username label; the username rule is a hint under the field', async () => {
    const { MerchantFormDialog } = await import('@/features/admin/merchants/MerchantFormDialog');
    inRouter(<MerchantFormDialog merchant="new" onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['معلومات النشاط التجاري', 'موقع المتجر / الاستلام', 'بيانات الدخول (تجريبية)']);
    const username = within(dialog).getByLabelText(/^اسم المستخدم/);
    expect(document.getElementById(username.getAttribute('aria-describedby')!)!.textContent).toContain('لتسجيل الدخول');
  });

  it('an emptied captain name shows the inline error and focuses the field', async () => {
    const { CaptainFormDialog } = await import('@/features/admin/captains/CaptainFormDialog');
    inRouter(<CaptainFormDialog captain={S().captains.find((c) => c.id === 'c-ahmad')!} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(/الاسم الكامل/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(within(dialog).getByText('الاسم الكامل مطلوب')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/الاسم الكامل/)).toHaveFocus();
  });

  it('editing a legacy-category merchant explains it and requires one of the four', async () => {
    const { MerchantFormDialog } = await import('@/features/admin/merchants/MerchantFormDialog');
    const hail = S().merchants.find((m) => m.id === 'm-hail')!;
    inRouter(<MerchantFormDialog merchant={hail} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/مقهى \(فئة سابقة\)/)).toBeInTheDocument();
    expect((within(dialog).getByLabelText(/فئة النشاط التجاري/) as HTMLSelectElement).value).toBe('');
  });
});
