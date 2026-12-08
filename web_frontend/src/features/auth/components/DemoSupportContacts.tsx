import { useAppStore } from '@/app/state';
import { SupportContactList } from '@/features/support/SupportContacts';

/**
 * The demo's configured support contacts (local prototype data), for the demo login's
 * "Forgot password?" dialog only. Renders nothing when the demo has none enabled. Never used on
 * the real `/login`, whose contacts would have to come from the SHAHM API.
 */
export function DemoSupportContacts() {
  const hasContacts = useAppStore((s) => s.supportContacts.some((c) => c.enabled));
  if (!hasContacts) return null;
  return (
    <div className="mt-4">
      <SupportContactList compact />
    </div>
  );
}
