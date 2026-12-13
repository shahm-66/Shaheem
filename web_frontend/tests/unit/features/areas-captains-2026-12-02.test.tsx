// @vitest-environment jsdom
// Owner request 2026-12-02: «إضافة حزمة مناطق» (review before writing) and the Captain admin dialogs.
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { ServiceAreasPage } from '@/features/admin/service-areas/ServiceAreasPage';
import { CaptainFormDialog } from '@/features/admin/captains/CaptainFormDialog';
import { CaptainStatusDialog } from '@/features/admin/captains/CaptainStatusDialog';
import { CaptainsPage } from '@/features/admin/captains/CaptainsPage';

const S = () => useAppStore.getState();
const inRouter = (node: ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);
const dialog = () => screen.getByRole('dialog');

beforeEach(() => S().resetDemo());

async function openBundleWithTwoRoots() {
  const user = userEvent.setup();
  inRouter(<ServiceAreasPage />);
  await user.click(screen.getByRole('button', { name: 'إضافة حزمة مناطق' }));
  expect(screen.getByRole('heading', { name: 'إضافة حزمة مناطق' })).toBeInTheDocument();
  expect(within(dialog()).queryByRole('textbox', { name: /القائمة/ })).not.toBeInTheDocument();
  await user.selectOptions(within(dialog()).getByLabelText(/المحافظة/), 'amman');
  await user.type(within(dialog()).getByLabelText(/^اسم المنطقة/), 'النخيل');
  await user.click(within(dialog()).getByRole('button', { name: 'إضافة تفرع من هذه المنطقة' }));
  await user.type(within(dialog()).getByLabelText(/اسم التفرع 1/), 'الشمالي');
  await user.click(within(dialog()).getByRole('button', { name: 'إضافة منطقة جديدة' }));
  await user.type(within(dialog()).getAllByLabelText(/^اسم المنطقة/)[1], 'خلدا');
  return user;
}

describe('«إضافة حزمة مناطق»', () => {
  it('«إنشاء» opens the review and writes nothing; «رجوع للتعديل» keeps the draft', async () => {
    const before = S().areas.length;
    const user = await openBundleWithTwoRoots();
    await user.click(within(dialog()).getByRole('button', { name: 'إنشاء' }));
    expect(screen.getByRole('heading', { name: 'مراجعة حزمة المناطق' })).toBeInTheDocument();
    expect(within(dialog()).getByText('موجودة مسبقاً — لن تُنشأ مجدداً')).toBeInTheDocument();
    expect(within(dialog()).getByText('إضافة المناطق لا تفعّل تغطيتها للتجار ولا تضيف أسعار توصيل.')).toBeInTheDocument();
    expect(S().areas.length).toBe(before);
    await user.click(within(dialog()).getByRole('button', { name: 'رجوع للتعديل' }));
    expect(within(dialog()).getByDisplayValue('الشمالي')).toBeInTheDocument();
    expect(S().areas.length).toBe(before);
  });

  it('«تأكيد الإنشاء» creates everything at once and shows the governorate', async () => {
    const before = S().areas.length;
    const user = await openBundleWithTwoRoots();
    await user.click(within(dialog()).getByRole('button', { name: 'إنشاء' }));
    await user.click(within(dialog()).getByRole('button', { name: 'تأكيد الإنشاء' }));
    expect(S().areas.length).toBe(before + 2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('المحافظة')).toHaveValue('amman');
    expect(screen.getByText('الشمالي')).toBeInTheDocument();
  });

  it('errors block the review: missing governorate, blank area and blank subdivision', async () => {
    const user = userEvent.setup();
    inRouter(<ServiceAreasPage />);
    await user.click(screen.getByRole('button', { name: 'إضافة حزمة مناطق' }));
    await user.click(within(dialog()).getByRole('button', { name: 'إضافة تفرع من هذه المنطقة' }));
    await user.click(within(dialog()).getByRole('button', { name: 'إنشاء' }));
    expect(screen.getByRole('heading', { name: 'إضافة حزمة مناطق' })).toBeInTheDocument();
    expect(document.getElementById('bundle-gov-msg')).toHaveTextContent('اختر المحافظة');
    expect(within(dialog()).getAllByText('الاسم مطلوب').length).toBe(2);
  });

  it('closing with an unsaved draft asks before discarding it', async () => {
    const user = await openBundleWithTwoRoots();
    await user.click(within(dialog()).getByRole('button', { name: 'إلغاء' }));
    expect(screen.getByRole('heading', { name: 'تجاهل الحزمة؟' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'متابعة التعديل' }));
    expect(screen.getByDisplayValue('النخيل')).toBeInTheDocument();
  });

  it('the review shows a refreshed summary when areas changed before confirm', async () => {
    const user = await openBundleWithTwoRoots();
    await user.click(within(dialog()).getByRole('button', { name: 'إنشاء' }));
    S().createZone({ governorateId: 'amman', name: 'النخيل', aliases: [] });
    const count = S().areas.length;
    await user.click(within(dialog()).getByRole('button', { name: 'تأكيد الإنشاء' }));
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('تغيّرت المناطق المحفوظة منذ المراجعة');
    expect(S().areas.length).toBe(count);
    await user.click(within(dialog()).getByRole('button', { name: 'تأكيد الإنشاء' }));
    expect(S().areas.length).toBe(count + 1);
  });

  it('uses «تفرع» wording on the table actions', () => {
    inRouter(<ServiceAreasPage />);
    expect(screen.getByRole('button', { name: 'إضافة تفرع إلى خلدا' })).toBeInTheDocument();
  });
});

describe('one header action for top-level areas (D-A107, 2026-12-08)', () => {
  it('a single area with aliases and notes is added through the bundle and shown in its governorate', async () => {
    const user = userEvent.setup();
    inRouter(<ServiceAreasPage />);
    await user.type(screen.getByLabelText('بحث في المناطق والتفرعات'), 'لا شيء يطابق');
    await user.click(screen.getByRole('button', { name: 'إضافة حزمة مناطق' }));
    await user.selectOptions(within(dialog()).getByLabelText(/المحافظة/), 'amman');
    await user.type(within(dialog()).getByLabelText(/^اسم المنطقة/), 'الروابي');
    await user.type(within(dialog()).getByLabelText(/^أسماء بديلة/), 'Rawabi، روابي');
    await user.type(within(dialog()).getByLabelText(/^ملاحظات/), 'قرب الدوار');
    await user.click(within(dialog()).getByRole('button', { name: 'إنشاء' }));
    expect(screen.getByRole('heading', { name: 'مراجعة حزمة المناطق' })).toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'تأكيد الإنشاء' }));
    const saved = S().areas.find((a) => a.name === 'الروابي');
    expect(saved).toMatchObject({ governorateId: 'amman', parentId: null, aliases: ['Rawabi', 'روابي'], notes: 'قرب الدوار' });
    // The saved governorate is selected and the search cleared, so the new row is visible.
    expect(screen.getByLabelText('المحافظة')).toHaveValue('amman');
    expect(screen.getByLabelText('بحث في المناطق والتفرعات')).toHaveValue('');
    expect(screen.getByText('الروابي')).toBeInTheDocument();
  });

  it('row edit and a direct subdivision with aliases and notes still work from the keyboard', async () => {
    const user = userEvent.setup();
    inRouter(<ServiceAreasPage />);
    const khalda = S().areas.find((a) => a.name === 'خلدا' && !a.parentId)!;

    screen.getByRole('button', { name: 'إضافة تفرع إلى خلدا' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'تفرع جديد' })).toBeInTheDocument();
    await user.type(within(dialog()).getByLabelText(/اسم التفرع/), 'الحي الغربي');
    await user.type(within(dialog()).getByLabelText(/أسماء بديلة/), 'West Khalda');
    await user.type(within(dialog()).getByLabelText(/ملاحظات داخلية/), 'خلف المدارس');
    await user.click(within(dialog()).getByRole('button', { name: 'حفظ' }));
    expect(S().areas.find((a) => a.name === 'الحي الغربي')).toMatchObject({ parentId: khalda.id, governorateId: khalda.governorateId, aliases: ['West Khalda'], notes: 'خلف المدارس' });

    screen.getByRole('button', { name: 'تعديل خلدا' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'تعديل المنطقة' })).toBeInTheDocument();
    const notes = within(dialog()).getByLabelText(/ملاحظات داخلية/);
    await user.clear(notes);
    await user.type(notes, 'ملاحظة معدلة');
    await user.click(within(dialog()).getByRole('button', { name: 'حفظ' }));
    expect(S().areas.find((a) => a.id === khalda.id)?.notes).toBe('ملاحظة معدلة');

    expect(screen.getByRole('switch', { name: 'تفعيل خلدا' })).toBeInTheDocument(); // status stays a keyboard control
  });
});

describe('Captain admin dialogs', () => {
  it('edit never shows or sends the password; reset is a separate action', async () => {
    const user = userEvent.setup();
    const captain = S().captains.find((c) => c.id === 'c-omar')!;
    inRouter(<CaptainFormDialog captain={captain} onClose={() => {}} />);
    expect(screen.queryByLabelText(/^كلمة المرور/)).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(S().authenticate(captain.username, 'demo1234').ok).toBe(true);

    await user.click(screen.getByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
    const field = screen.getByLabelText(/كلمة المرور الجديدة/);
    expect(field).toHaveValue('');
    await user.type(field, 'Fresh-Pass9');
    await user.click(screen.getByRole('button', { name: 'تعيين كلمة المرور' }));
    expect(screen.getByRole('alert')).toHaveTextContent('أضف الشرطة السفلية «_». احذف المسافات وأي حرف أو رمز غير مسموح.');
    expect(S().authenticate(captain.username, 'demo1234').ok).toBe(true);
    await user.clear(field);
    await user.type(field, 'FreshPass9_');
    await user.click(screen.getByRole('button', { name: 'تعيين كلمة المرور' }));
    expect(S().authenticate(captain.username, 'FreshPass9_').ok).toBe(true);
    expect(S().authenticate(captain.username, 'demo1234').ok).toBe(false);
  });

  it('shows rating 0 numerically and an unrated Captain as «لم يُقيَّم»', () => {
    S().rateCaptain('c-ahmad', 0, '');
    inRouter(<CaptainsPage />);
    expect(screen.getAllByLabelText('التقييم 0 من 5').length).toBeGreaterThan(0);
    expect(screen.getAllByText('لم يُقيَّم').length).toBeGreaterThan(0);
  });

  it('the rating form can set a valid 0 and shows the numeric value', async () => {
    const user = userEvent.setup();
    const { CaptainRatingForm } = await import('@/features/admin/captains/CaptainRatingForm');
    const omar = S().captains.find((c) => c.id === 'c-omar')!;
    inRouter(<CaptainRatingForm captain={omar} />);
    expect(screen.getByText('لم يُقيَّم بعد')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '0 من 5' }));
    expect(screen.getByText('0/5')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'حفظ التقييم' }));
    expect(S().captains.find((c) => c.id === 'c-omar')?.rating).toBe(0);
  });

  it('the status dialog explains the active-delivery guard truthfully', () => {
    const busy = S().captains.find((c) => c.id === 'c-samer')!; // on_the_way in the seed
    inRouter(<CaptainStatusDialog captain={busy} onClose={() => {}} />);
    expect(screen.getByText(/لدى الكابتن توصيل نشط/)).toBeInTheDocument();
  });

  it('activation says the Captain stays unavailable', () => {
    S().setCaptainStatus('c-omar', false);
    const off = S().captains.find((c) => c.id === 'c-omar')!;
    inRouter(<CaptainStatusDialog captain={off} onClose={() => {}} />);
    expect(screen.getByText(/يبقى الكابتن «غير متاح»/)).toBeInTheDocument();
  });
});
