import type { Session } from './store';

/**
 * Who may use the **web** portal (owner, 2026-12-06): Admin and Merchant only. Captains use the
 * separate SHAHM Captain app (Flutter) against the server; their accounts, records and Admin
 * management stay — only the web Captain screens are gone.
 */
export type WebSession = Extract<Session, { role: 'admin' | 'merchant' }>;

export const CAPTAIN_WEB_SIGNIN_REFUSED = 'حسابات الكباتن تعمل من تطبيق كابتن شهم على الجوال، وليس من الموقع.';

export const isWebSession = (session: Session | null | undefined): session is WebSession =>
  !!session && (session.role === 'admin' || session.role === 'merchant');
