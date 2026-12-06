// Shared helpers for the API-layer tests: JSON responses and a scripted fetch.
import { vi } from 'vitest';

export const ORIGIN = 'http://localhost:5147';

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export const problem = (status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json(status, { status, code, ...extra }, headers);

export const tokens = (accessToken = 'at-1', role = 'Admin') =>
  json(200, { tokenType: 'Bearer', accessToken, user: { userId: 'u-1', username: 'admin', role, fullName: 'مدير', clientType: 'admin_web' } });

export type Call = { url: string; init: RequestInit };

/** A scripted fetch: each call takes the next answer (a Response, an Error to throw, or a function of the call). */
export function scripted(...answers: Array<Response | Error | ((c: Call) => Response | Promise<Response>)>) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    const next = answers.shift();
    if (!next) throw new Error(`unexpected call ${call.url}`);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(call) : next;
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

export const header = (c: Call, name: string) => (c.init.headers as Record<string, string> | undefined)?.[name];
