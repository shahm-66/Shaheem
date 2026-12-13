// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { ORDER_TOTAL_ERROR } from '@/domain/orderTotal';
import { captainBalance } from '@/application/store';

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

const { LiveMapPage } = await import('@/features/admin/live-map/LiveMapPage');
const { WalletsPage } = await import('@/features/admin/WalletsPage');
const { ServiceAreasPage } = await import('@/features/admin/service-areas/ServiceAreasPage');
const { DashboardPage } = await import('@/features/admin/dashboard/DashboardPage');
const { AdminSettingsPage } = await import('@/features/admin/AdminSettingsPage');
const { RequestCaptainPanel } = await import('@/features/merchant/request-captain/RequestCaptainPanel');

const S = () => useAppStore.getState();
const inRouter = (node: ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

beforeEach(() => S().resetDemo());

describe('1 · «أرباح شهم» on the dashboard', () => {
  it('shows realised commission only, with Amman periods', async () => {
    S().rechargeWallet('c-ahmad', 5_000, 'op-ui-1'); // a top-up must not show as revenue
    inRouter(<DashboardPage />);
    const card = screen.getByRole('heading', { name: 'أرباح شهم' }).closest('section')!;
    expect(within(card).getByText(/العمولات المحصلة من الطلبات المسلّمة/)).toBeInTheDocument();
    expect(within(card).getByText(/0\.00/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'الإجمالي' }));
    expect(within(card).getByRole('button', { name: 'الإجمالي' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('3 · live map shows only Available (recent report) and delivering Captains', () => {
  it('offline and suspended Captains get no pin, even with a stored coordinate', () => {
    S().tick(Date.now()); // the simulated 60 s reports
    inRouter(<LiveMapPage />);
    const pins = screen.getAllByTestId('marker').map((m) => m.getAttribute('title'));
    expect(pins).not.toContain('خالد النسور'); // offline, has an old coordinate
    expect(pins).not.toContain('ليث العبادي'); // suspended
    expect(pins).toContain('أحمد العمري');
    expect(screen.queryByRole('button', { name: /^غير متاح/ })).not.toBeInTheDocument();
  });
});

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
    // One header action since D-A107 (2026-12-08): the bundle button; no standalone top-level create.
    expect(screen.getByRole('button', { name: 'إضافة حزمة مناطق' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'منطقة جديدة' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^منطقة/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'استيراد مناطق' })).not.toBeInTheDocument();
  });
});

describe('7 · wallet dialog (D-A109/D-A110): recharge amount only, debit with reason, no 5 JOD cap', () => {
  it('a recharge above 5.000 JOD records exactly one credit with no reason', async () => {
    inRouter(<WalletsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'شحن محفظة عمر الزعبي' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/المرجع|السبب/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    const before = captainBalance(S(), 'c-omar');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '7.250');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('الرصيد المتوقع بعد العملية')).toBeInTheDocument();
    const count = S().walletTx.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الشحن' }));
    expect(S().walletTx.length).toBe(count + 1);
    expect(S().walletTx[0]).toMatchObject({ captainId: 'c-omar', amount: 7_250, type: 'recharge' });
    expect(S().walletTx[0].reason).toBeUndefined();
    expect(captainBalance(S(), 'c-omar')).toBe(before + 7_250);
  });

  it('a debit needs a reason, may go below zero and warns at or below −1.000 JOD', async () => {
    inRouter(<WalletsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'خصم من محفظة عمر الزعبي' }));
    const dialog = screen.getByRole('dialog');
    const before = captainBalance(S(), 'c-omar');
    const amount = (before + 1_500) / 1000;
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), amount.toFixed(3));
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('اكتب سبب الخصم')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/سبب الخصم/), 'تسوية');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByRole('note')).toHaveTextContent('−1.000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الخصم' }));
    expect(S().walletTx[0]).toMatchObject({ captainId: 'c-omar', type: 'manual_debit', amount: -(before + 1_500), reason: 'تسوية' });
    expect(captainBalance(S(), 'c-omar')).toBe(-1_500);
    // The row now shows the balance condition, and both actions stay available on a negative balance.
    expect(screen.getAllByText('الرصيد دون الحد').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'خصم من محفظة عمر الزعبي' })).toBeEnabled();
    expect(screen.getByText(/خصم يدوي — تسوية/)).toBeInTheDocument();
  });

  it('an existing balance above 5.000 JOD is shown as recorded and still takes a top-up (D-A109)', () => {
    // c-ahmad's seeded history is 10 JOD.
    const before = captainBalance(S(), 'c-ahmad');
    expect(before).toBeGreaterThan(5_000);
    expect(S().rechargeWallet('c-ahmad', 1, 'op-over')).toMatchObject({ ok: true });
    expect(captainBalance(S(), 'c-ahmad')).toBe(before + 1);
  });

  it('the page no longer shows the 5.000 JOD ceiling', () => {
    inRouter(<WalletsPage />);
    expect(screen.queryByText(/الحد الأقصى للرصيد/)).not.toBeInTheDocument();
    expect(screen.queryByText('المتبقي حتى حد الرصيد')).not.toBeInTheDocument();
  });
});

describe('8 · commission rate and password reset in settings', () => {
  it('a rate change asks for confirmation with old and new values', async () => {
    inRouter(<AdminSettingsPage />);
    const rate = screen.getByLabelText('نسبة العمولة (%)');
    await userEvent.clear(rate);
    await userEvent.type(rate, '15');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));
    const dialog = screen.getByRole('dialog', { name: 'تغيير نسبة العمولة؟' });
    expect(within(dialog).getByText('20%')).toBeInTheDocument();
    expect(within(dialog).getByText('15%')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد التغيير' }));
    expect(S().settings.commissionBp).toBe(1500);
  });

  it('a reset shows a one-time password and never the current one', async () => {
    const merchant = S().merchants[0];
    inRouter(<AdminSettingsPage />);
    await userEvent.selectOptions(screen.getByLabelText('الحساب'), merchant.id);
    await userEvent.click(screen.getByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'إعادة تعيين كلمة المرور؟' })).getByRole('button', { name: 'إعادة التعيين' }));
    const handoff = screen.getByRole('dialog', { name: 'كلمة المرور المؤقتة' });
    const temp = handoff.querySelector('code')!.textContent!;
    expect(temp).toMatch(/^[A-Za-z2-9_]{12}$/);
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

describe('1 · the Captain wallet shows the commission debit as a deduction', () => {
  it('after a delivery: one «عمولة شهم» line with a minus sign', async () => {
    const { WalletTab } = await import('@/features/captain/OtherTabs');
    const { id } = (S().createOrder('m-sanabel', { areaId: 'a-khalda' }) as { ok: true; value: { id: string } }).value;
    const offer = S().offers.find((o) => o.orderId === id && o.status === 'pending')!;
    S().acceptOffer(offer.id, offer.captainId);
    for (let i = 0; i < 4; i++) { S().arriveAtPickup(id, offer.captainId); S().advanceDelivery(id, offer.captainId); }
    const captain = S().captains.find((c) => c.id === offer.captainId)!;
    const order = S().orders.find((o) => o.id === id)!;
    render(<WalletTab view={{ captain, balance: 0, eligibility: { eligible: true, reasons: [] }, freshness: 'none', opStatus: 'available', presence: 'hidden' }} />);
    expect(screen.getByText(`عمولة شهم — الطلب ${order.reference}`)).toBeInTheDocument();
    expect(screen.getAllByText((t) => t.startsWith('−')).length).toBe(1);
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

describe('Create Merchant form: the new-password rules (D-P53)', () => {
  it('shows the rules with the exact underscore; names each broken one; keeps the value as typed', async () => {
    const { MerchantFormDialog } = await import('@/features/admin/merchants/MerchantFormDialog');
    inRouter(<MerchantFormDialog merchant="new" onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('8 أحرف على الأقل');
    expect(dialog.textContent).toContain('والشرطة السفلية «_»');
    await userEvent.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(within(dialog).getByText('كلمة المرور مطلوبة')).toBeInTheDocument();
    const password = within(dialog).getByLabelText(/^كلمة المرور/, { selector: 'input' });
    await userEvent.type(password, ' أ ');
    expect(password).toHaveValue(' أ ');
    expect(within(dialog).queryByText('كلمة المرور مطلوبة')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(within(dialog).getByText(/أقصر من 8 أحرف.*أضف الشرطة السفلية «_».*غير مسموح/)).toBeInTheDocument();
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
    expect(dialog.innerHTML).not.toContain('demo1234');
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
