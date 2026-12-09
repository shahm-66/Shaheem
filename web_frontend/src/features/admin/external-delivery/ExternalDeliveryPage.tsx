import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { PageHeader } from '@/shared/components/ui';
import { BackendAdminGate } from '../backend/BackendAdminGate';
import { ExternalDeliveryForm } from './ExternalDeliveryForm';

/**
 * «إنشاء توصيل خارجي» (owner, 2026-12-07): an Admin opens a delivery on behalf of a registered
 * Merchant who asked over WhatsApp or another channel. With the SHAHM API configured, the screen
 * sits behind the real Admin session like other server screens; without it, the form is still shown
 * for review with empty, clearly labelled reads — never sample Merchants.
 */
export function ExternalDeliveryPage() {
  const backend = useBackend();
  return (
    <>
      <PageHeader
        title="إنشاء توصيل خارجي"
        description="إنشاء طلب توصيل نيابةً عن تاجر مسجّل تواصل عبر واتساب أو قناة أخرى."
        actions={
          <Link to="/admin/orders" className="inline-flex items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <ArrowRight className="h-4 w-4" aria-hidden />
            العودة إلى الطلبات
          </Link>
        }
      />
      {backend ? (
        <BackendAdminGate purpose="صفحة التوصيل الخارجي">{(b) => <ExternalDeliveryForm port={b.merchantDirectory ?? null} />}</BackendAdminGate>
      ) : (
        <ExternalDeliveryForm port={null} />
      )}
    </>
  );
}
