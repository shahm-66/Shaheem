// Captain administration (owner request 2026-12-02): profile edits never touch the password, the
// reset is a separate audited action, and a notes-only edit leaves the rating metadata unchanged.
import { describe, expect, it, vi } from 'vitest';
import { FIXTURE_PASSWORD } from '@/application/demoCredentials';
import { failureOf, newStore, valueOf } from './storeHarness';

describe('updateCaptain (profile only)', () => {
  it('changes name, phone and username but never the password', () => {
    const s = newStore();
    const c = s.state().captains.find((x) => x.id === 'c-omar')!;
    valueOf(s.state().updateCaptain(c.id, { fullName: 'عمر الزعبي الجديد', phone: c.phone, username: 'omar_new' }));
    expect(s.state().captains.find((x) => x.id === c.id)).toMatchObject({ fullName: 'عمر الزعبي الجديد', username: 'omar_new' });
    expect(s.state().authenticate('omar_new', FIXTURE_PASSWORD).ok).toBe(true);
  });

  it('rejects an invalid or taken username', () => {
    const s = newStore();
    const [a, b] = s.state().captains;
    expect(s.state().updateCaptain(a.id, { fullName: a.fullName, phone: a.phone, username: b.username })).toMatchObject({ ok: false, code: 'username_taken' });
    expect(s.state().updateCaptain(a.id, { fullName: a.fullName, phone: a.phone, username: 'bad name!' }).ok).toBe(false);
  });
});

describe('explicit password reset', () => {
  it('sets the new password and audits the reset without it', () => {
    const s = newStore();
    valueOf(s.state().resetAccountPassword({ role: 'captain', id: 'c-omar' }, 'NewPass123_'));
    const { username } = s.state().captains.find((x) => x.id === 'c-omar')!;
    expect(s.state().authenticate(username, 'NewPass123_').ok).toBe(true);
    expect(s.state().authenticate(username, FIXTURE_PASSWORD).ok).toBe(false);
    expect(JSON.stringify(s.state().adminAudit)).not.toContain('NewPass123_');
  });
});

describe('rating metadata', () => {
  it('0 is a real rating, distinct from not rated', () => {
    const s = newStore();
    expect(s.state().captains.find((x) => x.id === 'c-omar')?.rating).toBeUndefined();
    valueOf(s.state().rateCaptain('c-omar', 0, ''));
    expect(s.state().captains.find((x) => x.id === 'c-omar')).toMatchObject({ rating: 0, ratedBy: expect.any(String), ratedAt: expect.any(Number) });
  });

  it('a notes-only edit keeps the rating time and author and audits «notes changed» without the text', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const s = newStore();
      valueOf(s.state().rateCaptain('c-omar', 4, ''));
      const rated = s.state().captains.find((x) => x.id === 'c-omar')!;
      vi.setSystemTime(Date.now() + 60_000);
      const audits = s.state().adminAudit.length;
      valueOf(s.state().rateCaptain('c-omar', 4, 'ملاحظة سرية'));
      const after = s.state().captains.find((x) => x.id === 'c-omar')!;
      expect(after).toMatchObject({ rating: 4, ratedAt: rated.ratedAt, ratedBy: rated.ratedBy });
      expect(s.state().adminAudit.length).toBe(audits + 1);
      expect(s.state().adminAudit[0]).toMatchObject({ kind: 'captain_notes', targetId: 'c-omar' });
      expect(JSON.stringify(s.state().adminAudit)).not.toContain('ملاحظة سرية');
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects an out-of-range value', () => {
    const s = newStore();
    expect(failureOf(s.state().rateCaptain('c-omar', -1, ''))).toBe('التقييم يجب أن يكون بين 0 و5');
  });
});
