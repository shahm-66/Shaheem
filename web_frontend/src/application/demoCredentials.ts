import type { AppData } from './data';
import { uid } from './orderMutations';

/**
 * Demo sign-in without any stored credential (D-A118). An account in the saved data carries only
 * `credentialRef`, a random id that is not derived from the password. The password itself stays in
 * this object, in memory, until the page is reloaded or closed. After that the account is still
 * reachable from the demo accounts panel, which asks for no password.
 *
 * Prototype only: real accounts are checked by the SHAHM server.
 */

/** Reference of the fictional fixture accounts. Their password is a constant of the code, nobody's own. */
export const FIXTURE_CREDENTIAL_REF = 'fixture';
export const FIXTURE_PASSWORD = 'demo1234';

type CredentialOwners = Pick<AppData, 'merchants' | 'captains' | 'registrationRequests'>;

export interface DemoCredentials {
  /** Holds a new password in memory and returns the reference to save on the account. */
  issue(password: string): string;
  matches(ref: string | undefined, password: string): boolean;
  /** Forgets every password whose reference the given data no longer uses (reset, rejection, failed save). */
  prune(data: CredentialOwners): void;
}

export function createDemoCredentials(): DemoCredentials {
  const passwords = new Map<string, string>();
  return {
    issue(password) {
      const ref = uid('cred');
      passwords.set(ref, password);
      return ref;
    },
    matches(ref, password) {
      const expected = ref === FIXTURE_CREDENTIAL_REF ? FIXTURE_PASSWORD : passwords.get(ref ?? '');
      return expected !== undefined && password === expected;
    },
    prune(data) {
      const used = new Set([...data.merchants, ...data.captains, ...data.registrationRequests].map((owner) => owner.credentialRef));
      for (const ref of passwords.keys()) if (!used.has(ref)) passwords.delete(ref);
    },
  };
}
