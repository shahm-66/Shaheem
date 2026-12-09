import { describe, expect, it } from 'vitest';
import { PHONE_ERROR } from '@/domain/phone';
import { PICKUP_REQUIRED } from '@/application/merchantLocation';
import { captainInput, failureOf, memoryRepository, merchantInput, newStore, valueOf } from './storeHarness';
import { DEBIT_REASON_ERROR, RECHARGE_AMOUNT_ERROR } from '@/domain/wallet';
import { captainBalance } from '@/application/store';
import { ACCOUNT_PASSWORD_REQUIRED, USERNAME_INVALID, USERNAME_TAKEN } from '@/domain/account';
import { duplicateUsernames } from '@/application/accountIdentity';

describe('createMerchant', () => {
  it.each([
    [{ businessName: '  ' }, 'اسم النشاط التجاري مطلوب'],
    [{ category: null }, 'اختر فئة النشاط التجاري'],
    [{ phone: '123' }, PHONE_ERROR],
    [{ governorateId: 'nowhere' }, 'اختر منطقة تابعة للمحافظة المختارة'],
    [{ areaId: 'a-khalda', governorateId: 'irbid' }, 'اختر منطقة تابعة للمحافظة المختارة'],
    [{ pickup: { lat: 0, lng: 0 } }, PICKUP_REQUIRED],
    [{ username: 'ab' }, 'اسم المستخدم: 3 أحرف إنجليزية أو أرقام على الأقل'],
    [{ password: '' }, ACCOUNT_PASSWORD_REQUIRED],
    [{ username: 'captain1' }, USERNAME_TAKEN],
    [{ username: 'ADMIN' }, USERNAME_TAKEN],
  ])('rejects %j', (over, message) => {
    const { state } = newStore();
    expect(failureOf(state().createMerchant(merchantInput(over) as never))).toBe(message);
  });

  it('creates an active merchant with a normalised phone and a derived address', () => {
    const { state } = newStore();
    const id = valueOf(state().createMerchant(merchantInput({ phone: '٠٧٩ ١١١ ٢٢٣٣' }) as never));
    expect(state().merchants.find((m) => m.id === id)).toMatchObject({ status: 'active', phone: '0791112233', address: 'الجبيهة، عمّان' });
  });
});

describe('updateMerchant / setMerchantStatus', () => {
  it('fails for an unknown merchant', () => {
    const { state } = newStore();
    expect(failureOf(state().updateMerchant('m-nobody', merchantInput() as never))).toBe('التاجر غير موجود');
    expect(failureOf(state().setMerchantStatus('m-nobody', false))).toBe('التاجر غير موجود');
  });

  it('keeps its own username without a "taken" error', () => {
    const { state } = newStore();
    const m = state().merchants.find((x) => x.id === 'm-sanabel')!;
    valueOf(state().updateMerchant(m.id, { ...m, businessName: 'السنابل الجديد' }));
    expect(state().merchants.find((x) => x.id === 'm-sanabel')?.businessName).toBe('السنابل الجديد');
  });

  it('a legacy merchant with an unchanged text address stays valid, but still needs a category', () => {
    const { state } = newStore();
    const legacy = state().merchants.find((x) => x.id === 'm-yasmine')!;
    expect(legacy.areaId).toBeNull();
    expect(failureOf(state().updateMerchant(legacy.id, legacy))).toBe('اختر فئة النشاط التجاري');
    valueOf(state().updateMerchant(legacy.id, { ...legacy, category: 'online_page' as const, phone: '0790000299' }));
    expect(state().merchants.find((x) => x.id === 'm-yasmine')).toMatchObject({ areaId: null, phone: '0790000299' });
  });

  it('deactivates and reactivates', () => {
    const { state } = newStore();
    valueOf(state().setMerchantStatus('m-hail', false));
    expect(state().merchants.find((m) => m.id === 'm-hail')?.status).toBe('inactive');
    valueOf(state().setMerchantStatus('m-hail', true));
    expect(state().merchants.find((m) => m.id === 'm-hail')?.status).toBe('active');
  });
});

describe('captains', () => {
  it.each([
    [{ fullName: ' ' }, 'اسم الكابتن مطلوب'],
    [{ phone: ' ' }, 'رقم هاتف الكابتن مطلوب'],
    [{ phone: '12' }, PHONE_ERROR],
    [{ username: 'merchant1' }, USERNAME_TAKEN],
  ])('createCaptain rejects %j', (over, message) => {
    const { state } = newStore();
    expect(failureOf(state().createCaptain(captainInput(over)))).toBe(message);
  });

  it('a new captain starts active but offline, with GPS ok and no location', () => {
    const { state } = newStore();
    const id = valueOf(state().createCaptain(captainInput()));
    const captain = state().captains.find((c) => c.id === id);
    expect(captain).toMatchObject({ status: 'active', availability: 'offline', gpsSignal: 'ok' });
    expect(captain?.lastLocation).toBeUndefined();
  });

  it('updateCaptain validates and saves', () => {
    const { state } = newStore();
    expect(failureOf(state().updateCaptain('c-nobody', captainInput()))).toBe('الكابتن غير موجود');
    expect(failureOf(state().updateCaptain('c-ahmad', captainInput({ fullName: '' })))).toBe('الاسم ورقم الهاتف مطلوبان');
    expect(failureOf(state().updateCaptain('c-ahmad', captainInput({ phone: '1' })))).toBe(PHONE_ERROR);
    valueOf(state().updateCaptain('c-ahmad', captainInput({ fullName: 'أحمد', username: 'captain1' })));
    expect(state().captains.find((c) => c.id === 'c-ahmad')?.fullName).toBe('أحمد');
  });

  it('cannot deactivate a captain on an active delivery', () => {
    const { state } = newStore();
    expect(failureOf(state().setCaptainStatus('c-samer', false))).toBe('لا يمكن إيقاف كابتن لديه توصيل نشط');
    expect(failureOf(state().setCaptainStatus('c-nobody', false))).toBe('الكابتن غير موجود');
  });

  it('deactivating a captain takes them offline and withdraws their pending offers', () => {
    const { state } = newStore();
    valueOf(state().createOrder('m-sanabel', { customerPhone: '0791234567', areaId: 'a-khalda' }));
    const offer = state().offers.find((o) => o.status === 'pending')!;
    valueOf(state().setCaptainStatus(offer.captainId, false));
    expect(state().offers.find((o) => o.id === offer.id)?.status).toBe('withdrawn');
    expect(state().captains.find((c) => c.id === offer.captainId)).toMatchObject({ status: 'inactive', availability: 'offline' });
  });

  it('rateCaptain stores the rating and trims notes (blank → none)', () => {
    const { state } = newStore();
    valueOf(state().rateCaptain('c-ahmad', 3, '  ملاحظة  '));
    expect(state().captains.find((c) => c.id === 'c-ahmad')).toMatchObject({ rating: 3, adminNotes: 'ملاحظة' });
    valueOf(state().rateCaptain('c-ahmad', undefined, '   '));
    expect(state().captains.find((c) => c.id === 'c-ahmad')?.adminNotes).toBeUndefined();
    expect(failureOf(state().rateCaptain('c-nobody', 1, ''))).toBe('الكابتن غير موجود');
  });
});

describe('wallet top-up (demo ledger)', () => {
  it('validates captain, operation and amount (0, negative, fractional fils)', () => {
    const { state } = newStore();
    expect(failureOf(state().rechargeWallet('c-nobody', 1_000, 'op-1'))).toBe('الكابتن غير موجود');
    expect(failureOf(state().rechargeWallet('c-ahmad', 1_000, ' '))).toBe('تعذّر تسجيل العملية، أعد المحاولة');
    expect(failureOf(state().rechargeWallet('c-ahmad', 0, 'op-2'))).toBe(RECHARGE_AMOUNT_ERROR);
    expect(failureOf(state().rechargeWallet('c-ahmad', -500, 'op-3'))).toBe(RECHARGE_AMOUNT_ERROR);
    expect(failureOf(state().rechargeWallet('c-ahmad', 1.5, 'op-4'))).toBe(RECHARGE_AMOUNT_ERROR);
  });

  it('a recharge is recorded with its key, actor and no typed reason; above 5.000 JOD is accepted (D-A109)', () => {
    const { state } = newStore();
    expect(valueOf(state().rechargeWallet('c-yazan', 5_000, 'op-a'))).toEqual({ duplicate: false });
    expect(state().walletTx[0]).toMatchObject({ captainId: 'c-yazan', type: 'recharge', amount: 5_000, idempotencyKey: 'recharge:op-a', actor: { role: 'admin' } });
    expect(state().walletTx[0].reason).toBeUndefined();
    // D-A109 superseded the D-A75/D-A84 resulting-balance ceiling: an over-cap balance takes more.
    const before = captainBalance(state(), 'c-ahmad');
    expect(valueOf(state().rechargeWallet('c-ahmad', 7_500, 'op-big'))).toEqual({ duplicate: false });
    expect(captainBalance(state(), 'c-ahmad')).toBe(before + 7_500);
  });

  it('a retried confirmation never credits twice; a reused id for a different amount is refused', () => {
    const { state } = newStore();
    const before = state().walletTx.length;
    valueOf(state().rechargeWallet('c-yazan', 2_000, 'op-b'));
    expect(valueOf(state().rechargeWallet('c-yazan', 2_000, 'op-b'))).toEqual({ duplicate: true });
    expect(state().walletTx.length).toBe(before + 1);
    expect(failureOf(state().rechargeWallet('c-yazan', 3_000, 'op-b'))).toBe('رقم العملية مستخدم لعملية أخرى');
  });

  it('a failed save leaves no credit behind', () => {
    const repo = memoryRepository();
    const { state } = newStore(repo);
    const before = state().walletTx.length;
    repo.failNextSave = true;
    expect(state().rechargeWallet('c-yazan', 2_000, 'op-c').ok).toBe(false);
    expect(state().walletTx.length).toBe(before);
  });
});

describe('wallet manual debit (demo ledger, D-A109/D-A110)', () => {
  it('validates captain, operation, amount and the required reason', () => {
    const { state } = newStore();
    expect(failureOf(state().debitWallet('c-nobody', 1_000, 'سبب', 'd-1'))).toBe('الكابتن غير موجود');
    expect(failureOf(state().debitWallet('c-ahmad', 1_000, 'سبب', ' '))).toBe('تعذّر تسجيل العملية، أعد المحاولة');
    for (const bad of [0, -500, 1.5]) expect(failureOf(state().debitWallet('c-ahmad', bad, 'سبب', `d-${bad}`))).toBe(RECHARGE_AMOUNT_ERROR);
    expect(failureOf(state().debitWallet('c-ahmad', 1_000, '   ', 'd-2'))).toBe(DEBIT_REASON_ERROR);
  });

  it('records one negative audited adjustment and may take the balance below zero', () => {
    const { state } = newStore();
    const before = captainBalance(state(), 'c-yazan');
    expect(valueOf(state().debitWallet('c-yazan', before + 2_000, '  تسوية حساب  ', 'd-a'))).toEqual({ duplicate: false });
    expect(state().walletTx[0]).toMatchObject({ captainId: 'c-yazan', type: 'manual_debit', amount: -(before + 2_000), reason: 'تسوية حساب', idempotencyKey: 'debit:d-a', actor: { role: 'admin' } });
    expect(captainBalance(state(), 'c-yazan')).toBe(-2_000);
    // Still allowed on a negative balance.
    expect(valueOf(state().debitWallet('c-yazan', 500, 'خصم ثانٍ', 'd-b'))).toEqual({ duplicate: false });
    expect(captainBalance(state(), 'c-yazan')).toBe(-2_500);
  });

  it('a retried confirmation never debits twice; a reused id for a different amount is refused', () => {
    const { state } = newStore();
    const before = state().walletTx.length;
    valueOf(state().debitWallet('c-yazan', 1_000, 'سبب', 'd-r'));
    expect(valueOf(state().debitWallet('c-yazan', 1_000, 'سبب', 'd-r'))).toEqual({ duplicate: true });
    expect(state().walletTx.length).toBe(before + 1);
    expect(failureOf(state().debitWallet('c-yazan', 2_000, 'سبب', 'd-r'))).toBe('رقم العملية مستخدم لعملية أخرى');
  });
});

describe('merchant passwords: any non-empty value, kept exactly (owner 2026-11-25)', () => {
  it.each(['a', '1', '!', 'مرحبا', 'a b', ' abc '])('accepts %j unchanged, and it signs in', (password) => {
    const { state } = newStore();
    const id = valueOf(state().createMerchant(merchantInput({ password }) as never));
    expect(state().merchants.find((m) => m.id === id)!.password).toBe(password);
    expect(state().authenticate('newshop', password).ok).toBe(true);
    if (password !== password.trim()) expect(state().authenticate('newshop', password.trim()).ok).toBe(false);
  });

  it('rejects an empty password on create and on edit', () => {
    const { state } = newStore();
    expect(failureOf(state().createMerchant(merchantInput({ password: '' }) as never))).toBe(ACCOUNT_PASSWORD_REQUIRED);
    const m = state().merchants[0];
    expect(failureOf(state().updateMerchant(m.id, { ...m, password: '' } as never))).toBe(ACCOUNT_PASSWORD_REQUIRED);
  });

  it('a merchant created with a short password can still be edited', () => {
    const { state } = newStore();
    const id = valueOf(state().createMerchant(merchantInput({ password: 'a' }) as never));
    const m = state().merchants.find((x) => x.id === id)!;
    valueOf(state().updateMerchant(id, { ...m, businessName: 'اسم جديد' } as never));
  });

  it('username syntax is unchanged; password resets keep their 6-character temporary password', () => {
    const { state } = newStore();
    expect(failureOf(state().createMerchant(merchantInput({ username: 'ab', password: 'a' }) as never))).toBe(USERNAME_INVALID);
    expect(state().resetAccountPassword({ role: 'merchant', id: state().merchants[0].id }, 'a').ok).toBe(false);
  });
});

describe('captain passwords follow the same rule as merchants (owner 2026-11-25)', () => {
  it.each(['a', '1', '123', '!', 'مرحبا', 'a b', ' abc ', '   '])('captain accepts %j unchanged and signs in', (password) => {
    const { state } = newStore();
    const id = valueOf(state().createCaptain(captainInput({ password })));
    expect(state().captains.find((c) => c.id === id)!.password).toBe(password);
    expect(state().authenticate('newcap', password).ok).toBe(true);
  });

  it('both roles reject an empty password with the same message and code', () => {
    const { state } = newStore();
    const m = state().createMerchant(merchantInput({ password: '' }) as never);
    const c = state().createCaptain(captainInput({ password: '' }));
    expect(m).toMatchObject({ ok: false, error: ACCOUNT_PASSWORD_REQUIRED, code: 'password_required' });
    expect(c).toMatchObject({ ok: false, error: ACCOUNT_PASSWORD_REQUIRED, code: 'password_required' });
  });
});

describe('one global username namespace (owner 2026-11-25)', () => {
  const taken = (r: { ok: boolean; code?: string; error?: string }) => expect(r).toMatchObject({ ok: false, code: 'username_taken', error: USERNAME_TAKEN });

  it('merchant ↔ captain, merchant ↔ merchant, captain ↔ captain and admin collisions are refused', () => {
    const { state } = newStore();
    valueOf(state().createMerchant(merchantInput({ username: 'omar123' }) as never));
    taken(state().createCaptain(captainInput({ username: 'omar123' })));
    taken(state().createMerchant(merchantInput({ username: 'captain1', phone: '0791112234' }) as never));
    taken(state().createMerchant(merchantInput({ username: 'merchant1', phone: '0791112235' }) as never));
    taken(state().createCaptain(captainInput({ username: 'captain2' })));
    taken(state().createCaptain(captainInput({ username: 'ADMIN' })));
  });

  it('case and outer spaces do not make a different username; the trimmed value is stored', () => {
    const { state } = newStore();
    valueOf(state().createMerchant(merchantInput({ username: 'Store_A' }) as never));
    taken(state().createMerchant(merchantInput({ username: 'store_a', phone: '0791112236' }) as never));
    const id = valueOf(state().createCaptain(captainInput({ username: ' mohammad ' })));
    expect(state().captains.find((c) => c.id === id)!.username).toBe('mohammad');
    expect(state().authenticate('MOHAMMAD', 'secret1').ok).toBe(true);
    taken(state().createCaptain(captainInput({ username: 'mohammad', phone: '0795556678' })));
  });

  it('a different username is allowed; an account keeps its own username on edit', () => {
    const { state } = newStore();
    valueOf(state().createMerchant(merchantInput({ username: 'store1' }) as never));
    const id = valueOf(state().createMerchant(merchantInput({ username: 'store2', phone: '0791112237' }) as never));
    const m = state().merchants.find((x) => x.id === id)!;
    valueOf(state().updateMerchant(id, { ...m, businessName: 'محدّث' } as never));
    taken(state().updateMerchant(id, { ...m, username: 'STORE1' } as never));
  });

  it('suspended accounts keep their username', () => {
    const { state } = newStore();
    const suspended = state().captains.find((c) => c.status === 'inactive')!;
    taken(state().createMerchant(merchantInput({ username: suspended.username }) as never));
  });

  it('two creates with the same username: the first wins, the second gets a typed conflict', () => {
    const { state } = newStore();
    const first = state().createMerchant(merchantInput({ username: 'race' }) as never);
    const second = state().createCaptain(captainInput({ username: 'race' }));
    expect(first.ok).toBe(true);
    taken(second);
    expect([...state().merchants, ...state().captains].filter((a) => a.username === 'race')).toHaveLength(1);
  });

  it('duplicates already in saved data are reported, not changed', () => {
    const { state } = newStore();
    const merchants = state().merchants.map((m, i) => (i === 0 ? { ...m, username: 'Captain1' } : m));
    expect(duplicateUsernames({ merchants, captains: state().captains })).toEqual(['captain1']);
    expect(duplicateUsernames(state())).toEqual([]);
  });
});

describe('merchant business categories: exactly four (owner 2026-11-27)', () => {
  it('only مطاعم / محل حلويات / شركات أون لاين / صفحات أون لاين can be saved', async () => {
    const { MERCHANT_CATEGORIES } = await import('@/domain/types');
    expect(MERCHANT_CATEGORIES).toEqual(['restaurant', 'sweets_shop', 'online_company', 'online_page']);
    const { state } = newStore();
    for (const category of MERCHANT_CATEGORIES) {
      valueOf(state().createMerchant(merchantInput({ category, username: `u_${category}`, phone: '0791112233' }) as never));
    }
    for (const old of ['cafe', 'pharmacy', 'grocery', 'other']) {
      expect(failureOf(state().createMerchant(merchantInput({ category: old, username: `x_${old}` }) as never))).toBe('اختر فئة النشاط التجاري');
    }
  });

  it('a stored legacy category is kept as is until Admin picks one of the four on the next save', () => {
    const { state } = newStore();
    const hail = state().merchants.find((m) => m.id === 'm-hail')!;
    expect(hail.category).toBe('cafe'); // fixture record from the earlier list — untouched
    expect(failureOf(state().updateMerchant(hail.id, hail as never))).toBe('اختر فئة النشاط التجاري');
    expect(state().merchants.find((m) => m.id === 'm-hail')!.category).toBe('cafe');
    valueOf(state().updateMerchant(hail.id, { ...hail, category: 'restaurant' } as never));
    expect(state().merchants.find((m) => m.id === 'm-hail')!.category).toBe('restaurant');
  });
});
