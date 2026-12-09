import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { REAL_ADMIN } from '@/app/routes';
import { Card, EmptyState, PageHeader } from '@/shared/components/ui';

/**
 * Any other path under the real `/admin` (for example a bookmark of a demo screen from before
 * 2026-12-07, such as `/admin/orders`). The page is not on the SHAHM API yet. It says so and links
 * back to the real dashboard. It never redirects into the demo: the demo stays an explicit choice
 * at `/demo/login`.
 */
export function LiveAdminNotFound() {
  return (
    <>
      <PageHeader title="الصفحة غير متاحة" />
      <Card>
        <EmptyState
          icon={<Compass className="h-6 w-6" />}
          title="هذه الصفحة غير موجودة في لوحة الإدارة الحية"
          description="قد تكون رابطاً قديماً لصفحة لم تُربط بخادم شهم بعد. تظهر في القائمة الجانبية الصفحات المتاحة فقط."
          action={
            <Link to={REAL_ADMIN} className="inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
              العودة إلى لوحة التحكم
            </Link>
          }
        />
      </Card>
    </>
  );
}
