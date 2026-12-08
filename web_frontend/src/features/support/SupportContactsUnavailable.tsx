import { Headphones } from 'lucide-react';
import { EmptyState } from '@/shared/components/ui';

/**
 * The neutral "no support channels yet" state. It reads no data, so a real screen can show it
 * without touching the prototype store: the live Merchant portal uses it until the SHAHM API
 * serves verified support contacts (2026-12-08). The demo list shows the same state when the demo
 * has no contacts configured.
 */
export function SupportContactsUnavailable() {
  return (
    <EmptyState
      icon={<Headphones className="h-6 w-6" />}
      title="قنوات التواصل مع شهم غير متاحة بعد"
      description="ستظهر هنا أرقام وقنوات دعم شهم الرسمية فور اعتمادها."
    />
  );
}
