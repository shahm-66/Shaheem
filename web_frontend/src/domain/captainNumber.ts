/**
 * The Captain registration number (D-A120): a permanent number issued when the account is created on
 * approval, shown as `KP-` and at least four digits (`KP-0001`, `KP-10000`). The live screens show the
 * server's text as it is; the demo issues and formats its own. It names a Captain to people and is never
 * an identifier in a request or a proof of access.
 */
export const CAPTAIN_NUMBER_PATTERN = /^KP-\d{4,}$/;

export const formatCaptainNumber = (value: number) => `KP-${String(value).padStart(4, '0')}`;

/** Reads a typed code as the server's search does: the prefix is needed, case and leading zeros are not significant. */
export function parseCaptainNumber(text: string): number | null {
  const digits = /^kp-([0-9٠-٩]{1,18})$/i.exec(text.trim())?.[1];
  const value = digits ? Number(digits.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))) : 0;
  return value > 0 ? value : null;
}

/** The next demo number. Demo Captains are never removed, so the highest number issued is still in the list. */
export const nextCaptainNumber = (captains: ReadonlyArray<{ captainNumber: number }>) =>
  captains.reduce((highest, c) => Math.max(highest, c.captainNumber), 0) + 1;
