/**
 * Runs the calls that replace or clear the refresh cookie (sign-in, refresh, sign-out) one at a time.
 *
 * The cookie is shared by every tab of this origin and each credential is single-use: two tabs that
 * refresh together would present the same one, and the server treats the second as a stolen copy and
 * revokes the session. With the Web Locks API the second tab waits, then sends the new cookie. The lock
 * carries nothing: no token is written anywhere or shared between tabs.
 *
 * Without Web Locks (an insecure origin, a test) calls are still one at a time within this tab.
 */
export type CredentialLock = <T>(task: () => Promise<T>) => Promise<T>;

export const CREDENTIAL_LOCK_NAME = 'shahm-refresh-credential';

export function createCredentialLock(locks: Pick<LockManager, 'request'> | null = globalThis.navigator?.locks ?? null): CredentialLock {
  if (locks) return (task) => locks.request(CREDENTIAL_LOCK_NAME, task) as ReturnType<typeof task>;
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}
