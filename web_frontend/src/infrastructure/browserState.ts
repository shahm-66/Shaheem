import type { AppData } from '@/application/data';
import type { AppRepository } from '@/application/ports/AppRepository';
import { DEFAULT_COMMISSION_BP, isValidCommissionBp } from '@/domain/commission';
export const STORAGE_KEY = 'shahm-demo-v10';
/** Earlier keys hold the old demo data, passwords included; they are removed, never read (owner, 2026-11-25). */
const LEGACY_KEY = /^shahm-demo-v\d+$/;

function removeLegacyData() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key !== STORAGE_KEY && LEGACY_KEY.test(key)) localStorage.removeItem(key);
  }
}

const ARRAY_KEYS = ['merchants', 'captains', 'areas', 'routes', 'prices', 'coverage', 'pricingAudit', 'orders', 'offers', 'walletTx', 'supportContacts', 'alerts', 'adminAudit', 'registrationRequests'] as const;

/**
 * 2026-12-13 (D-A120): numbers the Captains of an older save, oldest account first with the id as the
 * tie-break, after the highest number already issued. A number that exists is never changed.
 */
function withCaptainNumbers(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const captains = value as Array<Record<string, unknown> | null>;
  const numbered = (c: Record<string, unknown> | null) => Number.isSafeInteger(c?.captainNumber) && (c!.captainNumber as number) > 0;
  if (captains.every(numbered)) return value;
  let last = captains.reduce((highest, c) => (numbered(c) ? Math.max(highest, c!.captainNumber as number) : highest), 0);
  const issued = new Map(
    captains.filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && !numbered(c))
      .sort((a, b) => Number(a.createdAt) - Number(b.createdAt) || (String(a.id) < String(b.id) ? -1 : 1))
      .map((c) => [c, ++last]),
  );
  return captains.map((c) => (c && issued.has(c) ? { ...c, captainNumber: issued.get(c) } : c));
}

/**
 * Upgrades saved demo data from before the commission ledger (2026-11-25) in place of discarding
 * it: adds the empty audit trail and the default commission rate. Orders, wallet history and every
 * other record are kept exactly as saved. Anything that is not an object is returned unchanged.
 */
export function migrateAppData(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const v = value as Record<string, unknown>;
  const settings = v.settings && typeof v.settings === 'object' ? (v.settings as Record<string, unknown>) : null;
  // 2026-12-02: the demo wallet-eligibility threshold was removed (owner). It is a presenter setting,
  // not a financial record, so only that key is dropped; orders, ledger and history are untouched.
  // No hold was ever stored (it was derived from order snapshots), so nothing financial is rewritten.
  const demo = v.demo && typeof v.demo === 'object' ? (({ walletThreshold: _dropped, ...rest }) => rest)(v.demo as Record<string, unknown>) : v.demo;
  return {
    ...v,
    demo,
    captains: withCaptainNumbers(v.captains),
    adminAudit: v.adminAudit === undefined ? [] : v.adminAudit,
    // 2026-12-09: demo Captain registration queue (D-A115); older saves start with an empty queue.
    registrationRequests: v.registrationRequests === undefined ? [] : v.registrationRequests,
    settings: settings && !isValidCommissionBp(settings.commissionBp as number) ? { ...settings, commissionBp: DEFAULT_COMMISSION_BP } : v.settings,
  };
}

/**
 * Minimal shape check for data read back from localStorage (it can be corrupted or edited by hand).
 * Anything that fails falls back to fresh demo data instead of crashing the app.
 */
export function isAppDataShape(value: unknown): value is AppData {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    ARRAY_KEYS.every((k) => Array.isArray(v[k])) &&
    !!v.settings && typeof v.settings === 'object' &&
    !!v.demo && typeof v.demo === 'object' &&
    typeof v.seq === 'number' && Number.isFinite(v.seq)
  );
}

/**
 * Field names that may carry a credential. None of them belongs in the saved demo data (D-A118), so
 * they are dropped at any depth, on every save and on load, whatever the record type. Saves from
 * before 2026-12-13 hold `password` on merchants, captains and registration requests.
 */
const SECRET_FIELD = /passw(or)?d|passcode|passphrase|pwd|secret/i;
const withoutSecrets = (key: string, value: unknown) => (SECRET_FIELD.test(key) ? undefined : value);
const encode = (state: unknown) => JSON.stringify({ state, version: 1 }, withoutSecrets);

/** Reads one saved payload. Null = malformed or unsupported, so it cannot be trusted or cleaned. */
function decode(raw: string): AppData | null {
  try {
    const saved = JSON.parse(raw, withoutSecrets) as { version?: unknown; state?: unknown } | null;
    if (saved?.version !== 1) return null;
    const state = migrateAppData(saved.state);
    return isAppDataShape(state) ? state : null;
  } catch {
    return null;
  }
}

/**
 * Replaces an older save with its cleaned form at once. If the browser refuses the write, the entry
 * is removed rather than left with passwords; the loaded data is still in memory and is saved again
 * by the next change.
 */
function replaceSave(clean: string) {
  try {
    localStorage.setItem(STORAGE_KEY, clean);
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

export const browserRepository: AppRepository = {
  load() {
    try {
      removeLegacyData();
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return null;
      const state = decode(raw);
      if (!state) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      const clean = encode(state);
      if (clean !== raw) replaceSave(clean);
      return state;
    } catch {
      return null;
    }
  },
  save(data) { localStorage.setItem(STORAGE_KEY, encode(data)); },
};
export function observeStorage(key: string, refresh: () => void) {
  const handler = (e: StorageEvent) => { if (e.key === key) refresh(); };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
/** Existing single-browser demo lease, outside the application policy. */
export function startSimulationClock(tick: (now: number) => void) {
  const id = Math.random().toString(36).slice(2), key = 'shahm-demo-tick-leader';
  const timer = setInterval(() => {
    const now = Date.now();
    try {
      const raw = localStorage.getItem(key);
      const leader = raw ? JSON.parse(raw) as { id: string; at: number } : null;
      if (leader && leader.id !== id && now - leader.at < 3000) return;
      localStorage.setItem(key, JSON.stringify({ id, at: now }));
    } catch { /* Storage unavailable: retain local demo ticking. */ }
    tick(now);
  }, 1000);
  return () => clearInterval(timer);
}
