// «رقم الكابتن» in the demo (D-A120): format, code reading, issue on approval and older saves.
import { describe, expect, it } from 'vitest';
import { CAPTAIN_NUMBER_PATTERN, formatCaptainNumber, nextCaptainNumber, parseCaptainNumber } from '@/domain/captainNumber';
import { createEmptyData, createSeedData } from '@/infrastructure/seed';
import { migrateAppData } from '@/infrastructure/browserState';
import type { AppData } from '@/application/data';
import { memoryRepository, newStore, valueOf } from '../application/storeHarness';

describe('format and reading', () => {
  it('pads to four digits and keeps longer numbers whole', () => {
    expect([1, 42, 9999, 10000].map(formatCaptainNumber)).toEqual(['KP-0001', 'KP-0042', 'KP-9999', 'KP-10000']);
    for (const n of [1, 10000]) expect(formatCaptainNumber(n)).toMatch(CAPTAIN_NUMBER_PATTERN);
  });

  it('reads a code by its value and leaves other text to the ordinary search', () => {
    expect(['KP-0001', 'kp-1', ' KP-00001 ', 'KP-٠٠٠١'].map(parseCaptainNumber)).toEqual([1, 1, 1, 1]);
    expect(['1', '0001', 'KP0001', 'KP-', 'KP-0', 'KP-1x', 'kp.one', ''].map(parseCaptainNumber)).toEqual(Array(8).fill(null));
  });
});

describe('demo store', () => {
  const draft = (n: number) => ({ fullName: `كابتن ${n}`, phone: `079000000${n}`, username: `cap.new${n}`, password: 'Kite_47w' });

  it('issues the next number on approval only, once, and never changes it', () => {
    const { store } = newStore(memoryRepository(createEmptyData()));
    const first = valueOf(store.getState().submitCaptainRegistration(draft(1)));
    const second = valueOf(store.getState().submitCaptainRegistration(draft(2)));
    valueOf(store.getState().decideCaptainRegistration(first, 'reject'));
    expect(store.getState().captains).toEqual([]);
    const approved = valueOf(store.getState().decideCaptainRegistration(second, 'approve'));
    valueOf(store.getState().decideCaptainRegistration(second, 'approve'));
    expect(store.getState().captains.map((c) => [c.id, c.captainNumber])).toEqual([[approved.captainId, 1]]);
    valueOf(store.getState().updateCaptain(approved.captainId!, { fullName: 'اسم آخر', phone: '0790000009', username: 'cap.renamed' }));
    expect(store.getState().captains[0].captainNumber).toBe(1);
    expect(nextCaptainNumber(store.getState().captains)).toBe(2);
  });

  it('numbers an older save by account age and keeps the numbers that exist', () => {
    const seed = createSeedData();
    const older = { ...seed, captains: [...seed.captains].reverse().map(({ captainNumber: _n, ...c }) => c) };
    const migrated = migrateAppData(older) as AppData;
    expect([...migrated.captains].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.captainNumber)).toEqual(seed.captains.map((_, i) => i + 1));
    const again = migrateAppData(migrated) as AppData;
    expect(again.captains).toBe(migrated.captains);
    const mixed = migrateAppData({ ...seed, captains: [{ ...seed.captains[0], captainNumber: 7 }, { ...seed.captains[1], captainNumber: undefined }] }) as AppData;
    expect(mixed.captains.map((c) => c.captainNumber)).toEqual([7, 8]);
  });
});
