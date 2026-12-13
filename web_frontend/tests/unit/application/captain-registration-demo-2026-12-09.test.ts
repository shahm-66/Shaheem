// Demo Captain registration queue (D-A103 demo, demo parity D-A115): a request creates no Captain;
// approval creates exactly one; rejection creates none; a repeat changes nothing.
import { describe, expect, it } from 'vitest';
import { failureOf, newStore, valueOf } from './storeHarness';

const APPLICANT = { fullName: 'سامر خالد', phone: '0791112233', username: 'samer.k', password: 'SilverLantern73_' };

describe('demo Captain registrations', () => {
  it('a request waits in the queue and creates no Captain', () => {
    const s = newStore();
    const captains = s.state().captains.length;
    const id = valueOf(s.state().submitCaptainRegistration(APPLICANT));
    expect(s.state().registrationRequests[0]).toMatchObject({ id, status: 'pending', username: 'samer.k', phone: '0791112233' });
    expect(s.state().captains).toHaveLength(captains);
  });

  it('approval creates one offline Captain with the chosen credentials; a repeat is a no-op', () => {
    const s = newStore();
    const id = valueOf(s.state().submitCaptainRegistration(APPLICANT));
    const first = valueOf(s.state().decideCaptainRegistration(id, 'approve'));
    expect(first.changed).toBe(true);
    const captain = s.state().captains.find((c) => c.id === first.captainId)!;
    expect(captain).toMatchObject({ fullName: 'سامر خالد', username: 'samer.k', status: 'active', availability: 'offline' });
    expect(valueOf(s.state().authenticate('samer.k', APPLICANT.password))).toEqual({ role: 'captain', id: captain.id });
    const again = valueOf(s.state().decideCaptainRegistration(id, 'approve'));
    expect(again).toEqual({ changed: false, captainId: first.captainId });
    expect(s.state().captains.filter((c) => c.username === 'samer.k')).toHaveLength(1);
    expect(failureOf(s.state().decideCaptainRegistration(id, 'reject'))).toMatch(/مسبقاً/);
  });

  it('rejection creates nothing', () => {
    const s = newStore();
    const captains = s.state().captains.length;
    const id = valueOf(s.state().submitCaptainRegistration(APPLICANT));
    expect(valueOf(s.state().decideCaptainRegistration(id, 'reject')).changed).toBe(true);
    expect(s.state().registrationRequests[0].status).toBe('rejected');
    expect(s.state().captains).toHaveLength(captains);
  });

  it('refuses an invalid phone, a taken username and a second pending request for the same username', () => {
    const s = newStore();
    failureOf(s.state().submitCaptainRegistration({ ...APPLICANT, phone: '123' }));
    const taken = s.state().captains[0].username;
    failureOf(s.state().submitCaptainRegistration({ ...APPLICANT, username: taken }));
    expect(s.state().submitCaptainRegistration({ ...APPLICANT, password: 'river clouds' })).toMatchObject({ ok: false, code: 'password_policy' });
    valueOf(s.state().submitCaptainRegistration(APPLICANT));
    failureOf(s.state().submitCaptainRegistration({ ...APPLICANT, username: 'SAMER.K' }));
  });
});
