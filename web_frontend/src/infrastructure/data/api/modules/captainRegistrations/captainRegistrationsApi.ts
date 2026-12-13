import type { TablePage } from '@/application/tablePage';
import type { BackendAdminSession } from '../../session';
import { parseTablePage } from '../../tablePage';
import type { ApiResult } from '../../transport';

/**
 * Admin review routes of Captain self-registration (D-A103):
 * `GET /admin/captain-registration-requests/directory?status=…&page=…`, its count-only `…/summary`, and
 * `POST /admin/captain-registration-requests/{id}/approve|reject` (with `Idempotency-Key`).
 * Raw calls and strict DTO parsing; the mapping to the review port lives in the repository.
 */

export type RegistrationStatusDto = 'pending' | 'approved' | 'rejected';

/** `AdminCaptainRegistrationDto`. The server never sends a password, hash, proof or operation id. */
export interface CaptainRegistrationDto {
  requestId: string;
  fullName: string;
  phoneNumber: string;
  username: string;
  status: RegistrationStatusDto;
  submittedAt: string;
  decidedAt: string | null;
}

/** `AdminCaptainRegistrationDecision`. */
export interface RegistrationDecisionDto {
  requestId: string;
  status: RegistrationStatusDto;
  changed: boolean;
  decidedAt: string | null;
  captainUserId: string | null;
}

/** `AdminCaptainRegistrationSummary`: a count, never an applicant. */
export interface RegistrationSummaryDto { pending: number }

const STATUSES: readonly RegistrationStatusDto[] = ['pending', 'approved', 'rejected'];
export const asRegistrationStatus = (v: unknown): RegistrationStatusDto | null =>
  STATUSES.includes(v as RegistrationStatusDto) ? (v as RegistrationStatusDto) : null;
const str = (v: unknown): v is string => typeof v === 'string';

/** Strict row read: unknown fields are dropped, a missing field → `null`. */
export function parseRegistration(v: unknown): CaptainRegistrationDto | null {
  const r = v as Record<string, unknown> | null;
  const status = asRegistrationStatus(r?.status);
  if (!r || !status || !str(r.requestId) || !str(r.fullName) || !str(r.phoneNumber) || !str(r.username) || !str(r.submittedAt)) return null;
  return { requestId: r.requestId, fullName: r.fullName, phoneNumber: r.phoneNumber, username: r.username, status, submittedAt: r.submittedAt, decidedAt: str(r.decidedAt) ? r.decidedAt : null };
}

export function parseDecision(v: unknown): RegistrationDecisionDto | null {
  const r = v as Record<string, unknown> | null;
  const status = asRegistrationStatus(r?.status);
  if (!r || !status || !str(r.requestId) || typeof r.changed !== 'boolean') return null;
  return { requestId: r.requestId, status, changed: r.changed, decidedAt: str(r.decidedAt) ? r.decidedAt : null, captainUserId: str(r.captainUserId) ? r.captainUserId : null };
}

export function parseRegistrationSummary(v: unknown): RegistrationSummaryDto | null {
  const pending = (v as Record<string, unknown> | null)?.pending;
  return typeof pending === 'number' && Number.isInteger(pending) && pending >= 0 ? { pending } : null;
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createCaptainRegistrationsApi(session: Pick<BackendAdminSession, 'request'>) {
  return {
    async summary(): Promise<ApiResult<RegistrationSummaryDto>> {
      return typed(await session.request('/admin/captain-registration-requests/summary'), parseRegistrationSummary);
    },
    async list(status: RegistrationStatusDto, page: number): Promise<ApiResult<TablePage<CaptainRegistrationDto>>> {
      return typed(
        await session.request('/admin/captain-registration-requests/directory', { query: { status, page: String(page) } }),
        (body) => parseTablePage(body, parseRegistration),
      );
    },
    async decide(requestId: string, decision: 'approve' | 'reject', idempotencyKey: string): Promise<ApiResult<RegistrationDecisionDto>> {
      return typed(
        await session.request(`/admin/captain-registration-requests/${encodeURIComponent(requestId)}/${decision}`, {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
        parseDecision,
      );
    },
  };
}

export type CaptainRegistrationsApi = ReturnType<typeof createCaptainRegistrationsApi>;
