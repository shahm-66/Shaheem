import { useAppStore, captainEligibility } from '@/app/state';
import { merchantZoneOptions, pricedAreaIds, resolveZoneFee } from '@/application/queries';
import { polygonCentroid } from '@/domain/geo';
import { DISPATCH_ROUND_SEC, MAX_DISPATCH_RADIUS_M, MAX_DISPATCH_ROUNDS, isAutoDispatchEligible, roundPolicy } from '@/domain/dispatch';
import { commissionFils, isValidCommissionBp } from '@/domain/commission';
import { ammanDayKey, ammanWallTimeToEpoch, lastThreeAmmanDays } from '@/domain/time';
import { areaLabel, isDestinationActive } from '@/domain/regions';
import { isValidOptionalPhone, isValidPhone, normalizePhone } from '@/domain/phone';
import { AREA_HAS_NO_BOUNDARY, destinationPinError, isAreaOnly } from '@/domain/destination';
import { formatJodInput, parseJodAmount, parseJodInput } from '@/domain/money';
import { previewPricingCopy } from '@/application/pricingCopy';
import { MERCHANT_RECENT_PREVIEW, merchantOrderOverview, operationalKpis, platformKpis } from '@/application/dashboard';
import { dispatchQueues } from '@/application/dispatchQueues';
import { check, finish, section } from './harness';

// Business-rule checks against the real store and seed. Run with `npm test`.
const S = () => useAppStore.getState();
const at = (zoneId: string) => polygonCentroid(S().areas.find((a) => a.id === zoneId)!.polygon);
const PHONE = '0791111111';

section('Auth');
check(S().authenticate('admin', 'admin1234').ok, 'admin login');
const ml = S().authenticate('merchant1', 'demo1234');
check(ml.ok && ml.value.role === 'merchant' && ml.value.id === 'm-sanabel', 'merchant1 → Sanabel');
check(S().authenticate('captain1', 'demo1234').ok, 'captain1 login');
check(!S().authenticate('admin', 'wrong').ok, 'bad password rejected');

section('Business category (FE-CR §8)');
const base = { businessName: 'x', phone: '0790000888', governorateId: 'amman', areaId: 'a-jubaiha', pickup: { lat: 32.02, lng: 35.87 }, password: 'SilverLantern73_' };
check(!S().createMerchant({ ...base, category: null, username: 'nocat' }).ok, 'merchant without category rejected');
check(!S().createMerchant({ ...base, category: 'shoes' as any, username: 'badcat' }).ok, 'category outside taxonomy rejected');
check(S().merchants.find((m) => m.id === 'm-yasmine')!.category === null, 'legacy merchant stays uncategorised (not defaulted)');
const y = S().merchants.find((m) => m.id === 'm-yasmine')!;
const { id: _i, createdAt: _c, status: _s, ...yIn } = y;
check(!S().updateMerchant(y.id, yIn).ok, 'editing uncategorised merchant requires a category');
check(S().updateMerchant(y.id, { ...yIn, category: 'sweets_shop' }).ok && S().merchants.find((m) => m.id === y.id)!.category === 'sweets_shop', 'Admin sets category on edit');

section('Zone pricing setup (Spec §13)');
const created = S().createMerchant({ businessName: 'مطعم الجبيهة', category: 'restaurant', phone: '0790000999', governorateId: 'amman', areaId: 'a-jubaiha', pickup: { lat: 32.02, lng: 35.87 }, username: 'jubeiha', password: 'SilverLantern73_' });
check(created.ok, 'Admin registers new merchant');
const mid = created.ok ? created.value : '';
check(merchantZoneOptions(S(), mid).length === 0, 'new merchant has no zones yet');
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' }).ok, 'order blocked without zones');
check(S().setMerchantAreaPrice(mid, 'a-jubaiha', 1000).ok, 'add Jubeiha 1.00');
check(S().setMerchantAreaPrice(mid, 'a-tla', 1500).ok, "add Tla' Al-Ali 1.50");
check(S().setMerchantAreaPrice(mid, 'a-khalda', 2000).ok, 'add Khalda 2.00');
check(!S().setMerchantAreaPrice(mid, 'a-abdoun', 0).ok, 'zero fee rejected');
check(merchantZoneOptions(S(), mid).length === 0, 'priced but not covered → not orderable (CR v1.4 §2)');
check(pricedAreaIds(S(), mid).size === 3 && pricedAreaIds(S(), mid).has('a-khalda'), 'pricing filter counts distinct priced areas, independent of coverage');
check(S().setMerchantCoverage(mid, ['a-jubaiha', 'a-tla', 'a-khalda'], true).ok, 'Admin enables coverage for the priced zones');
check(S().prices.filter((p) => p.merchantId === mid && p.areaId === 'a-khalda').length === 1, 'no duplicate merchant-zone row');
check(merchantZoneOptions(S(), mid).length === 3, 'merchant selector shows 3 zones');
check(S().authenticate('jubeiha', 'SilverLantern73_').ok, 'new merchant can log in');

section('Order creation: required area, no customer pin (D-A88)');
const o1 = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', expectedFee: 2000 });
check(o1.ok, 'order to Khalda by area');
const order1 = S().orders.find((o) => o1.ok && o.id === o1.value.id)!;
check(order1.deliveryPrice === 2000 && order1.areaName === 'خلدا', 'order stores JOD 2.00');
check(!!order1.pricingSnapshotAt, 'pricing snapshot timestamp');
check(order1.customerName === undefined, 'a blank optional customer name is stored as absent, never a placeholder (owner 2026-12-02)');
check(order1.destination.position === undefined, 'no customer coordinates are stored on a new order');

section('Fee lock and re-confirmation');
check(S().setMerchantAreaPrice(mid, 'a-khalda', 2500).ok, 'Admin changes Khalda to 2.50');
const stale = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', expectedFee: 2000 });
check(!stale.ok && stale.code === 'fee_changed' && stale.currentFee === 2500, 'stale displayed fee → fee_changed with new fee');
const o2 = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', expectedFee: 2500 });
check(o2.ok && S().orders.find((o) => o.id === o2.value.id)!.deliveryPrice === 2500, 'second order uses 2.50');
check(S().orders.find((o) => o.id === order1.id)!.deliveryPrice === 2000, 'first order still 2.00');

section('Request validation');
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-abdoun' }).ok, 'zone not enabled for merchant rejected');
check(S().createOrder(mid, { customerPhone: '', areaId: 'a-khalda' }).ok, 'customer phone is optional (owner decision 2026-11-15)');
const noGoods = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' });
check(noGoods.ok && S().orders.find((x) => x.id === noGoods.value.id)!.mealValue === undefined, 'a blank «مجموع الطلب» is stored as absent, never 0');
S().setMerchantAreaPriceStatus(mid, 'a-tla', false);
check(!merchantZoneOptions(S(), mid).some((z) => z.area.id === 'a-tla'), 'disabled zone hidden from merchant');
S().setServiceAreaStatus('a-jubaiha', false);
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-jubaiha' }).ok, 'central zone deactivated → rejected');
S().setServiceAreaStatus('a-jubaiha', true);

section('Zones');
check(!S().createZone({ governorateId: 'amman', name: 'خلدا', aliases: [] }).ok, 'duplicate zone name rejected');
check(!S().createZone({ governorateId: 'amman', name: 'منطقة', aliases: ['Khalda'] }).ok, 'duplicate via alias rejected');
check(S().createZone({ governorateId: 'amman', name: 'ضاحية الرشيد', aliases: ['Rashid'] }).ok, 'new central zone');

section('Dispatch, delivery and wallet');
const o = S().orders.find((x) => o2.ok && x.id === o2.value.id)!;
check(o.status === 'awaiting_captain', `public dispatch still works (${o.status})`);
const offer = S().offers.find((x) => x.orderId === o.id && x.status === 'pending')!;
check(!!offer, 'offer created');
check(S().acceptOffer(offer.id, offer.captainId).ok, 'captain accepts');
for (let i = 0; i < 4; i++) { S().arriveAtPickup(o.id, offer.captainId); S().advanceDelivery(o.id, offer.captainId); }
check(S().orders.find((x) => x.id === o.id)!.status === 'delivered', 'delivered');
check(captainEligibility(S(), S().captains.find((c) => c.id === 'c-yazan')!).reasons.every((r) => (r as string) !== 'insufficient_wallet'), 'no wallet condition gates offers (hold and demo threshold removed, owner 2026-12-02)');

section('Dispatch rounds: 5 km → 10 km → 10 km, 60 s each, then Admin queue (owner 2026-11-25)');
const newOrder = () => {
  const r = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' });
  return r.ok ? r.value.id : '';
};
const orderById = (id: string) => S().orders.find((x) => x.id === id)!;
const pendingOf = (id: string) => S().offers.filter((x) => x.orderId === id && x.status === 'pending');
const ROUND_MS = DISPATCH_ROUND_SEC * 1000;

const r1 = newOrder();
const round1 = pendingOf(r1);
check(orderById(r1).dispatchAttempt! >= 1 && round1.length >= 1 && round1.length <= 3, 'a round starts immediately with at most 3 offers');
check(round1.every((x) => x.distanceMeters! <= roundPolicy(x.attempt!)!.radiusMeters), 'every offer is within its round radius of the Merchant');
const first = round1[0];
check(first.expiresAt - first.offeredAt === ROUND_MS && ROUND_MS === 60_000, 'round window is 60 seconds');
let clock = first.offeredAt;
for (let i = 0; i < MAX_DISPATCH_ROUNDS + 1; i++) {
  clock += ROUND_MS + 1000;
  S().tick(clock);
}
const exhausted = orderById(r1);
const cycleOffers = S().offers.filter((x) => x.orderId === r1 && x.round === exhausted.dispatchRound);
check(exhausted.status === 'dispatch_expired' && !!exhausted.queueReason, 'no acceptance → Admin queue with a reason');
check(new Set(cycleOffers.map((x) => x.captainId)).size === cycleOffers.length, 'no Captain is offered the same order twice in a cycle');
check(cycleOffers.every((x) => x.distanceMeters! <= MAX_DISPATCH_RADIUS_M), 'nobody beyond 10 km is ever offered');
check(pendingOf(r1).length === 0 && !S().offers.some((x) => x.orderId === r1 && (x.attempt ?? 0) > MAX_DISPATCH_ROUNDS), 'no fourth automatic round');
S().tick(clock + 5 * ROUND_MS);
check(orderById(r1).status === 'dispatch_expired', 'stays in the queue — never cancelled or delivered by expiry');
check(S().dispatchPublic(r1).ok && orderById(r1).dispatchAttempt! >= 1 && !orderById(r1).queueReason, 'explicit Admin publish starts a new cycle');
S().cancelOrder(r1, 'تنظيف الاختبار');

const r2 = newOrder();
const o2offer = pendingOf(r2)[0];
check(S().acceptOffer(o2offer.id, o2offer.captainId).ok, 'accepted in round 1');
S().tick(o2offer.offeredAt + 3 * ROUND_MS + 3000);
check(orderById(r2).status === 'accepted' && orderById(r2).dispatchAttempt === 1 && pendingOf(r2).length === 0, 'acceptance stops further rounds');
check(!S().acceptOffer(o2offer.id, o2offer.captainId).ok, 'accepting the same offer twice is refused');

const r3 = newOrder();
const o3offer = pendingOf(r3)[0];
S().tick(o3offer.expiresAt + 1);
check(orderById(r3).dispatchAttempt === 2, 'unanswered offers expire → next batch starts (Captains have no reject action)');
check(S().setPublicBroadcast(false).ok && orderById(r3).status === 'pending_dispatch' && pendingOf(r3).length === 0, 'broadcast off withdraws offers, no new public offers');
S().tick(Date.now() + 10 * ROUND_MS);
check(pendingOf(r3).length === 0, 'no rounds start while broadcast is off');
S().setPublicBroadcast(true);
S().cancelOrder(r3, 'تنظيف الاختبار');

section('Phone numbers: exactly 10 digits (FU-1.2 §1.3)');
check(isValidPhone('0791234567') && !isValidPhone('079123456') && !isValidPhone('07912345678'), '10 digits only');
check(normalizePhone('079 123-4567') === '0791234567' && normalizePhone('٠٧٩١٢٣٤٥٦٧') === '0791234567', 'separators dropped, Arabic digits converted, leading zero kept');
check(isValidOptionalPhone('') && !isValidOptionalPhone('123'), 'optional phone: blank valid, short invalid');
check(!S().createOrder(mid, { customerPhone: '079111111', areaId: 'a-khalda' }).ok, '9-digit customer phone rejected');
const spaced = S().createOrder(mid, { customerPhone: '079 111 1111', areaId: 'a-khalda' });
check(spaced.ok && orderById(spaced.value.id).customerPhone === '0791111111', 'customer phone stored normalised');
check(!S().createMerchant({ ...base, category: 'sweets_shop', phone: '079000088', username: 'shortphone' }).ok, 'merchant 9-digit phone rejected');
check(!S().createCaptain({ fullName: 'ك', phone: '07900001234', username: 'longphone', password: 'SilverLantern73_' }).ok, 'captain 11-digit phone rejected');
check(S().setMerchantAreaPrice(mid, 'a-tla', 1750).ok, 'prices are not phone-validated');

section('Governorates and delivery routes (FU-1.2 §7)');
check(!S().createZone({ governorateId: '', name: 'بلا محافظة', aliases: [] }).ok, 'zone requires a governorate');
const irbid = S().createZone({ governorateId: 'irbid', name: 'الحصن', aliases: [] });
const pricesBefore = JSON.stringify(S().prices);
const route = S().createRoute({ governorateId: 'amman', originAreaId: 'a-khalda', destinationAreaId: 'a-tla' });
check(route.ok && S().routes.length === 1, 'origin → destination route saved');
check(!S().createRoute({ governorateId: 'amman', originAreaId: 'a-khalda', destinationAreaId: 'a-tla' }).ok, 'duplicate route rejected');
check(!S().createRoute({ governorateId: 'amman', originAreaId: 'a-khalda', destinationAreaId: 'a-khalda' }).ok, 'same origin and destination rejected');
check(irbid.ok && !S().createRoute({ governorateId: 'amman', originAreaId: 'a-khalda', destinationAreaId: irbid.value }).ok, 'area outside the governorate rejected');
check(!S().createRoute({ governorateId: 'amman', originAreaId: '', destinationAreaId: 'a-tla' }).ok, 'missing origin rejected');
check(JSON.stringify(S().prices) === pricesBefore, 'routes do not change Merchant prices');

section('Merchant Governorate → Area → pickup point (D-A94, no City)');
const loc = { ...base, category: 'online_company' as const, phone: '0790000777' };
check(!S().createMerchant({ ...loc, governorateId: 'irbid', username: 'wronggov' }).ok, 'the Area must belong to the chosen Governorate');
check(!S().createMerchant({ ...loc, areaId: null, username: 'noarea' }).ok, 'Area required for a new merchant');
check(!S().createMerchant({ ...loc, governorateId: 'irbid', username: 'wrongcity' }).ok, 'Area from another City rejected');
const outside = S().createMerchant({ ...loc, pickup: { lat: 31.95, lng: 35.88 }, username: 'outside' });
check(outside.ok && S().merchants.find((m) => m.id === outside.value)!.areaId === 'a-jubaiha', 'a merchant may be registered outside the Area boundary; the Area is never reassigned (owner 2026-11-25)');
check(!S().createMerchant({ ...loc, pickup: { lat: 0, lng: 0 }, username: 'zero' }).ok, 'an unset (0,0) location is rejected');
const placed = S().createMerchant({ ...loc, username: 'placed' });
const placedM = S().merchants.find((m) => placed.ok && m.id === placed.value)!;
check(placed.ok && placedM.areaId === 'a-jubaiha' && placedM.pickup.lat === 32.02 && placedM.address.includes('الجبيهة'), 'saved with IDs, exact pin and derived label');
const legacy = S().merchants.find((m) => m.id === 'm-yasmine')!;
const { id: _li, createdAt: _lc, status: _ls, address: legacyAddress, ...legacyInput } = legacy;
check(!legacy.areaId && S().updateMerchant(legacy.id, legacyInput).ok && S().merchants.find((m) => m.id === legacy.id)!.address === legacyAddress, 'legacy text-address merchant stays editable and unchanged');
check(!S().updateMerchant(legacy.id, { ...legacyInput, pickup: { lat: 31.96, lng: 35.86 } }).ok, 'moving a legacy pin requires City and Area');

section('Copy merchant pricing (CR v1.3 §4)');
const newTarget = S().createMerchant({ ...loc, username: 'copytarget' });
const tid = newTarget.ok ? newTarget.value : '';
const priceOf = (m: string, a: string) => S().prices.find((x) => x.merchantId === m && x.areaId === a);
S().setMerchantAreaPrice(tid, 'a-khalda', 9000);
const srcKhalda = priceOf('m-sanabel', 'a-khalda')!.price;
const historic = S().orders.map((x) => [x.id, x.deliveryPrice]);
check(!S().copyMerchantPricing(tid, tid, 'fill_missing').ok, 'copying onto itself rejected');
const fill = previewPricingCopy(S(), 'm-sanabel', tid, 'fill_missing');
check(fill.counts.kept === 1 && fill.counts.update === 0 && fill.counts.add > 0, 'fill preview keeps the existing price');
const auditBefore = S().pricingAudit.length;
const filled = S().copyMerchantPricing('m-sanabel', tid, 'fill_missing');
check(filled.ok && filled.value.changed === fill.changes && priceOf(tid, 'a-khalda')!.price === 9000, 'default mode fills missing and does not overwrite');
check(S().pricingAudit.length === auditBefore + 1 && S().pricingAudit[0].changes.length === fill.changes && S().pricingAudit[0].actor !== '', 'copy is audited with its changes');
const countAfterFill = S().prices.filter((x) => x.merchantId === tid).length;
const retry = S().copyMerchantPricing('m-sanabel', tid, 'fill_missing');
check(retry.ok && retry.value.changed === 0 && S().prices.filter((x) => x.merchantId === tid).length === countAfterFill && S().pricingAudit.length === auditBefore + 1, 'retry is idempotent: no duplicates, no new audit');
const over = previewPricingCopy(S(), 'm-sanabel', tid, 'overwrite');
check(over.counts.update === 1 && S().copyMerchantPricing('m-sanabel', tid, 'overwrite').ok && priceOf(tid, 'a-khalda')!.price === srcKhalda, 'overwrite replaces only when explicitly chosen');
const stopArea = fill.rows[0].areaId;
S().setServiceAreaStatus(stopArea, false);
const skipPreview = previewPricingCopy(S(), 'm-sanabel', tid, 'fill_missing');
check(skipPreview.rows.find((r) => r.areaId === stopArea)?.action === 'skipped', 'stopped area is skipped and shown');
S().setServiceAreaStatus(stopArea, true);
check(JSON.stringify(S().orders.filter((x) => historic.some(([i]) => i === x.id)).map((x) => [x.id, x.deliveryPrice])) === JSON.stringify(historic), 'existing order fee snapshots unchanged');

section('Region catalogue without boundaries (CR v1.4 §1)');
const legacyPolygon = JSON.stringify(S().areas.find((a) => a.id === 'a-khalda')!.polygon);
check(S().updateZone('a-khalda', { notes: 'ملاحظة' }).ok && JSON.stringify(S().areas.find((a) => a.id === 'a-khalda')!.polygon) === legacyPolygon, 'editing an area keeps its legacy boundary untouched');
const plain = S().createZone({ governorateId: 'amman', name: 'منطقة بالاسم فقط', aliases: [] });
check(plain.ok && S().areas.find((a) => a.id === plain.value)!.polygon.length === 0, 'an area is created by name, with no coordinates');

section('Orders: destination and optional fields (CR v1.3 §8, v1.4 §4)');
const nameless = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' });
const namelessOrder = S().orders.find((x) => nameless.ok && x.id === nameless.value.id)!;
check(nameless.ok && namelessOrder.customerPhone === PHONE && namelessOrder.mealValue === undefined, 'customer name and goods value absent; required phone retained');
check(namelessOrder.destination.position === undefined && namelessOrder.destination.label !== '', 'area label stored; no customer coordinates and no typed description');
check(S().orders.some((x) => x.mealValue !== undefined), 'older orders keep their recorded goods value (read-only)');
check(!S().createOrder(mid, { customerPhone: '123', areaId: 'a-khalda' }).ok, 'a supplied phone must still be 10 digits');

section('Orders: required area, no customer pin (D-A88)');
const ordersBefore = S().orders.length;
check(!S().createOrder(mid, {} as never).ok && !S().createOrder(mid, { customerPhone: PHONE, areaId: '' }).ok, 'no area → rejected even with a valid value');
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'خلدا' }).ok, 'typed area name is not an area ID');
check(S().orders.length === ordersBefore, 'rejected requests create no order');

const zoneFee = resolveZoneFee(S(), mid, 'a-khalda');
const areaOnlyResult = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' });
const areaOnlyOrder = S().orders.find((x) => areaOnlyResult.ok && x.id === areaOnlyResult.value.id)!;
check(areaOnlyResult.ok && areaOnlyOrder.areaId === 'a-khalda' && areaOnlyOrder.deliveryPrice === (zoneFee.kind === 'ok' ? zoneFee.price : -1), 'area-only order created with the merchant + area fee');
check(areaOnlyOrder.destination.position === undefined && !areaOnlyOrder.destination.approximate && isAreaOnly(areaOnlyOrder.destination), 'area-only order stores no coordinates (no centroid, no 0,0)');
check(areaOnlyOrder.destination.label.includes(areaOnlyOrder.areaName), 'area-only label names the area');
// D-A88: a stray location/place field from an old client is ignored, never stored as customer GPS.
const stray = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', location: { lat: 31.99, lng: 35.83 }, placeName: 'مكان' } as never);
check(stray.ok && S().orders.find((x) => x.id === stray.value.id)!.destination.position === undefined, 'no customer coordinates are accepted on a new order');
const noBoundaryArea = S().createZone({ governorateId: 'amman', name: 'منطقة بلا حدود', aliases: [] });
check(noBoundaryArea.ok, 'an area needs no boundary/polygon');
if (noBoundaryArea.ok) {
  check(S().setMerchantAreaPrice(mid, noBoundaryArea.value, 1200).ok && S().setMerchantCoverage(mid, [noBoundaryArea.value], true).ok, 'covered and priced area without a boundary');
  const noBoundary = S().createOrder(mid, { customerPhone: PHONE, areaId: noBoundaryArea.value });
  check(noBoundary.ok && S().orders.find((x) => x.id === noBoundary.value.id)!.deliveryPrice === 1200, 'an area without a boundary can be ordered (no polygon requirement)');
}
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-abdoun' }).ok && resolveZoneFee(S(), mid, 'a-abdoun').kind === 'not_covered', 'not covered → blocked');
S().setMerchantCoverage(mid, ['a-abdoun'], true);
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-abdoun' }).ok && resolveZoneFee(S(), mid, 'a-abdoun').kind === 'no_price', 'covered but no merchant price → blocked, no invented fee');
S().setMerchantCoverage(mid, ['a-abdoun'], false);
const staleAreaOnly = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', expectedFee: 1 });
check(!staleAreaOnly.ok && staleAreaOnly.code === 'fee_changed', 'area-only order still re-confirms a changed fee');

const areaOnlyId = areaOnlyOrder.id;
const walk = (status: string) => S().orders.find((x) => x.id === areaOnlyId)!.status === status;
check(walk('pending_dispatch') || walk('awaiting_captain'), 'area-only order enters the normal dispatch flow');
S().tick(Date.now());
check(S().orders.find((x) => x.id === areaOnlyId)!.destination.position === undefined, 'simulation clock never invents coordinates for an area-only order');

section('Shared JOD parser (Admin money fields)');
const shown = (raw: string) => { const r = parseJodAmount(raw); return r.ok ? formatJodInput(r.fils) : null; };
const filsOf = (raw: string) => { const r = parseJodAmount(raw); return r.ok ? r.fils : null; };
for (const [raw, display, fils] of [
  ['50', '50.00', 50000], ['50.5', '50.50', 50500], ['50.125', '50.125', 50125], ['.5', '0.50', 500], ['1.005', '1.005', 1005],
  ['٥٠', '50.00', 50000], ['١٢٫٥', '12.50', 12500], ['12,5', '12.50', 12500], ['1,000.50', '1000.50', 1000500],
] as const) {
  check(shown(raw) === display && filsOf(raw) === fils, `"${raw}" → ${display} (${fils} fils)`);
}
for (const raw of ['abc', '-5', '+5', '.', '1.2.3', '50 د.أ', 'NaN', '1e3', '']) check(filsOf(raw) === null, `"${raw}" rejected`);
check(filsOf('50.1234') === null && filsOf('1,500') === null, 'a fourth decimal and the ambiguous "1,500" are refused, never guessed');
check(parseJodInput('0') === 0 && parseJodInput('2') === 2000 && parseJodInput('١٫٥') === 1500, 'parser still serves the Admin money fields');

section('Commission ledger (owner 2026-11-25): one debit per delivered order');
const txBefore = S().walletTx.length;
const legacyOrder = S().orders.find((x) => x.status === 'on_the_way' && x.commissionFils === undefined)!;
S().advanceDelivery(legacyOrder.id, legacyOrder.captainId!);
check(S().walletTx.length === txBefore, 'an order accepted before commission existed is never charged');
const charged = S().orders.find((x) => x.id === o.id)!;
const debits = S().walletTx.filter((t) => t.type === 'commission_debit' && t.orderId === o.id);
check(charged.commissionBp === 2000 && debits.length === 1 && debits[0].amount === -commissionFils(charged.deliveryPrice, 2000), 'the order delivered above has exactly one 20% debit of its fee snapshot');

section('Sub-areas (CR v1.4 §1.2)');
const parentRes = S().createZone({ governorateId: 'amman', name: 'ضاحية الاختبار', aliases: [] });
const parentId = parentRes.ok ? parentRes.value : '';
const sec1 = S().createZone({ governorateId: '', parentId, name: 'الحي الشرقي', aliases: [] });
const sec2 = S().createZone({ governorateId: '', parentId, name: 'الحي الغربي', aliases: [] });
const sec1Area = S().areas.find((a) => sec1.ok && a.id === sec1.value)!;
check(sec1.ok && sec2.ok && sec1Area.parentId === parentId && sec1Area.governorateId === 'amman', 'an area holds several subdivisions that inherit its governorate');
check(!S().createZone({ governorateId: '', parentId, name: 'الحي الشرقي', aliases: [] }).ok, 'duplicate section in the same area rejected');
check(S().createZone({ governorateId: '', parentId: 'a-khalda', name: 'الحي الشرقي', aliases: [] }).ok, 'same section name under another area is allowed');
check(!S().createZone({ governorateId: '', parentId: sec1Area.id, name: 'فرعي', aliases: [] }).ok, 'no section inside a section');
check(areaLabel(sec1Area, S().areas) === 'ضاحية الاختبار › الحي الشرقي', 'sections are named with their parent');
check(S().setMerchantAreaPrice(mid, sec1Area.id, 1300).ok && S().setMerchantCoverage(mid, [sec1Area.id], true).ok && resolveZoneFee(S(), mid, sec1Area.id).kind === 'ok', 'a section is its own priced destination');
check(resolveZoneFee(S(), mid, parentId).kind !== 'ok', 'no price is inherited from section to parent or back');
S().setServiceAreaStatus(parentId, false);
check(!isDestinationActive(S().areas.find((a) => a.id === sec1Area.id)!, S().areas) && resolveZoneFee(S(), mid, sec1Area.id).kind === 'zone_unavailable', 'stopping an area stops its sections');
S().setServiceAreaStatus(parentId, true);
const imported = S().importAreas({ governorateId: 'amman', lines: 'ضاحية الاختبار / الحي الشمالي\nحي مستورد\nحي مستورد' });
check(imported.ok && imported.value.created === 2 && imported.value.skipped === 2, 'import creates new names and skips existing ones');
check(!S().importAreas({ governorateId: '', lines: 'x' }).ok, 'import needs a governorate (no City is asked for)');

section('Merchant coverage (CR v1.4 §2)');
const covTarget = S().createMerchant({ ...base, category: 'online_page', phone: '0790000555', username: 'covtarget' });
const cid = covTarget.ok ? covTarget.value : '';
const activeIds = S().areas.filter((a) => isDestinationActive(a, S().areas)).map((a) => a.id);
check(S().setMerchantCoverage(cid, activeIds, true).ok && S().coverage.filter((c) => c.merchantId === cid).length === activeIds.length, 'select all covers every active destination');
check(merchantZoneOptions(S(), cid).length === 0, 'covered but unpriced → still not orderable (no invented fee)');
check(S().setMerchantCoverage(cid, activeIds, true).ok && S().coverage.filter((c) => c.merchantId === cid).length === activeIds.length, 'selecting again adds no duplicates');
S().setServiceAreaStatus('a-abdoun', false);
check(!S().setMerchantCoverage(cid, ['a-abdoun'], true).ok, 'a stopped destination cannot be newly enabled');
S().setServiceAreaStatus('a-abdoun', true);
const later = S().createZone({ governorateId: 'amman', name: 'منطقة جديدة لاحقاً', aliases: [] });
check(later.ok && !S().coverage.some((c) => c.merchantId === cid && c.areaId === later.value), 'areas added later are not auto-covered');
check(S().setMerchantCoverage(cid, activeIds, false).ok && S().coverage.every((c) => c.merchantId !== cid), 'clear all removes coverage only');

section('Commission as a percentage of the delivery fee (CR v1.4 §3)');
check(commissionFils(1000, 2000) === 200 && commissionFils(1500, 2000) === 300 && commissionFils(2000, 2000) === 400 && commissionFils(750, 2000) === 150, '20%: 1.000→0.200, 1.500→0.300, 2.000→0.400, 0.750→0.150');
check(commissionFils(1000, 1500) === 150, '15%: 1.000 → 0.150');
check(commissionFils(3, 2000) === 1 && commissionFils(2, 2000) === 0 && commissionFils(1, 5000) === 1, 'fractional fils round half up (0.6→1, 0.4→0, 0.5→1)');
check(commissionFils(1250, 1250) === 156, '12.5% of 1.250 = 156.25 → 156 fils');
check(isValidCommissionBp(0) && isValidCommissionBp(10000) && !isValidCommissionBp(10001) && !isValidCommissionBp(-1) && !isValidCommissionBp(12.5), 'rate limited to 0–100% in whole basis points');
let threw = false;
try { commissionFils(1.5, 2000); } catch { threw = true; }
check(threw, 'a non-integer fee is refused, never floated');

section('Scheduled requests are Admin-only (CR v1.4 §6)');
const T = Date.now();
const offersOf = (id: string) => S().offers.filter((x) => x.orderId === id);
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', requestType: 'scheduled' }).ok, 'scheduled needs a pickup time');
check(!S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: T - 60_000 }).ok, 'a past pickup time is rejected');
const sch = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: T + 3 * 3_600_000 });
const schId = sch.ok ? sch.value.id : '';
const schOrder = () => S().orders.find((x) => x.id === schId)!;
check(sch.ok && schOrder().status === 'pending_dispatch' && schOrder().requestType === 'scheduled' && !!schOrder().queueReason, 'scheduled order waits in the Admin queue');
check(offersOf(schId).length === 0, 'no public offer is made for it');
S().tick(T + 10 * 3_600_000);
check(offersOf(schId).length === 0 && schOrder().status === 'pending_dispatch', 'still no offers after its time passes (no auto release)');
check(!S().dispatchPublic(schId).ok && offersOf(schId).length === 0, 'Admin cannot publish it to everyone');
check(!isAutoDispatchEligible(schOrder()) && isAutoDispatchEligible({}), 'eligibility rule: scheduled no, immediate/legacy yes');
const freeCaptain = S().captains.find((c) => captainEligibility(S(), c).eligible)!;
check(!S().assignPrivate(schId, freeCaptain.id).ok, 'a scheduled order is not offered privately (no second acceptance)');
check(S().confirmScheduledCommitment(schId, freeCaptain.id).ok && schOrder().status === 'pending_dispatch' && schOrder().scheduledCommitment?.captainId === freeCaptain.id && !schOrder().captainId, 'Admin confirms a future commitment; it is not an active delivery');
check(offersOf(schId).length === 0, 'confirming a commitment creates no offer');
const imm = S().createOrder(mid, { customerPhone: PHONE, areaId: 'a-khalda' });
check(imm.ok && S().orders.find((x) => x.id === imm.value.id)!.requestType === 'immediate' && offersOf(imm.value.id).some((x) => x.mode === 'public'), 'immediate orders keep automatic dispatch');
S().cancelOrder(schId, 'تنظيف');
if (imm.ok) S().cancelOrder(imm.value.id, 'تنظيف');

section('Amman business time (CR v1.4 §6–7)');
check(ammanWallTimeToEpoch('2026-11-09', '10:00') === Date.UTC(2026, 10, 9, 7, 0), 'Amman 10:00 = 07:00 UTC');
check(ammanWallTimeToEpoch('2026-02-31', '10:00') === null && ammanWallTimeToEpoch('2026-11-09', '25:00') === null, 'impossible dates/times rejected');
const lateUtc = Date.UTC(2026, 10, 9, 22, 30); // 01:30 on the 10th in Amman
check(ammanDayKey(lateUtc) === '2026-11-10', 'calendar day follows Amman, not UTC');
check(JSON.stringify(lastThreeAmmanDays(lateUtc)) === JSON.stringify(['2026-11-10', '2026-11-09', '2026-11-08']), 'today, yesterday, day before (calendar days, not 72 hours)');
check(JSON.stringify(lastThreeAmmanDays(Date.UTC(2026, 2, 1, 12))) === JSON.stringify(['2026-03-01', '2026-02-28', '2026-02-27']), 'crosses a month boundary correctly');

section('Admin overview and merchant dashboard (application/dashboard.ts)');
{
  const now = Date.now();
  const st = S();
  const ops = operationalKpis(st.orders, now);
  check(ops.pendingDispatch + ops.needsAdmin + ops.offered + ops.activeDeliveries <= st.orders.length, 'KPI groups never exceed the order count');
  check(ops.activeDeliveries === st.orders.filter((o) => ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'].includes(o.status)).length, 'active deliveries KPI uses the delivery stages');
  const plat = platformKpis({ merchantCount: st.merchants.length, captainCount: st.captains.length });
  check(plat.merchants === st.merchants.length && plat.captains === st.captains.length, 'platform KPIs are the account totals');
  const q = dispatchQueues(st.orders);
  const ids = [...q.scheduled, ...q.intervention, ...q.waiting, ...q.offering].map((o) => o.id);
  check(new Set(ids).size === ids.length, 'distribution queues never list an order twice');
  check(q.scheduled.every((o) => o.requestType === 'scheduled') && [...q.intervention, ...q.waiting, ...q.offering].every((o) => o.requestType !== 'scheduled'), 'scheduled orders stay in their own queue');
  check(q.intervention.every((o) => o.status === 'dispatch_expired') && q.waiting.every((o) => o.status === 'pending_dispatch'), 'queues follow the order status');
  check(q.offering.every((o) => o.status === 'awaiting_captain' || o.status === 'offered_privately'), 'offers list holds only live offers');
  const ov = merchantOrderOverview(st.orders, 'm-sanabel');
  check(ov.active.concat(ov.history).every((o) => o.merchantId === 'm-sanabel'), 'merchant overview is isolated to one merchant');
  check(ov.history.every((o) => o.status === 'delivered' || o.status === 'cancelled') && ov.active.every((o) => o.status !== 'delivered' && o.status !== 'cancelled'), 'active vs finished split');
  check(MERCHANT_RECENT_PREVIEW === 3 && ov.history.slice(0, MERCHANT_RECENT_PREVIEW).length <= 3, 'dashboard preview shows at most three orders');
}

section('Header broadcast switch uses the one global setting');
{
  const activeBefore = S().orders.filter((o) => ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'].includes(o.status)).map((o) => o.id + o.status).join();
  check(S().setPublicBroadcast(false).ok && S().settings.publicBroadcast === false, 'stopping broadcast updates settings.publicBroadcast');
  const activeAfter = S().orders.filter((o) => ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'].includes(o.status)).map((o) => o.id + o.status).join();
  check(activeBefore === activeAfter, 'stopping broadcast never touches active deliveries');
  check(S().orders.every((o) => o.status !== 'awaiting_captain'), 'no public offers remain while broadcast is stopped');
  check(S().setPublicBroadcast(true).ok && S().settings.publicBroadcast === true, 'enabling broadcast restores the same setting');
}

finish();
