import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Marker } from 'react-leaflet';
import { LogOut, Store, UserCog } from 'lucide-react';
import { hasMappablePickup } from '@/application/merchantPortal';
import { Badge, Button, ConfirmDialog, PageHeader, SettingsRow, SettingsSection } from '@/shared/components/ui';
import { BaseMap } from '@/shared/components/map/BaseMap';
import { merchantIcon } from '@/shared/components/map/markers';
import { MerchantCategoryBadge } from '@/features/merchants/MerchantCategoryBadge';
import { useLiveMerchant } from './LiveMerchantContext';

/**
 * Live Merchant settings: the Merchant's own store and account from `GET /merchant/account`,
 * read-only (Admin manages profile, category and pickup), plus the user's own display number
 * (`U-1001`, Slice B) when the server sends it. The server sends no label for the
 * pickup's area yet, so the row says so instead of guessing one; the map shows the stored point
 * only when it is a real coordinate. Sign-out asks first, revokes the server session
 * (`POST /auth/logout` with the CSRF header) and returns to `/merchant/connect`.
 */
export function LiveMerchantSettingsPage() {
  const { backend, account } = useLiveMerchant();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const pickup = account.pickup;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="الإعدادات" description="بيانات متجرك وحسابك من خادم شهم. يديرها فريق شهم؛ للتعديل تواصل مع الدعم." />
      <div className="space-y-6">
        <SettingsSection title="معلومات المتجر" icon={<Store className="h-5 w-5" />}>
          <SettingsRow label="اسم النشاط التجاري" readOnly>{account.storeName}</SettingsRow>
          <SettingsRow label="فئة النشاط" readOnly>
            <MerchantCategoryBadge category={account.category} />
          </SettingsRow>
          <SettingsRow label="رقم هاتف المتجر" readOnly>
            <span dir="ltr">{account.storePhone}</span>
          </SettingsRow>
          <SettingsRow label="حالة الحساب" readOnly>
            <Badge tone={account.active ? 'success' : 'danger'} dot>{account.active ? 'مفعّل' : 'غير مفعّل'}</Badge>
          </SettingsRow>
          <SettingsRow label="موقع الاستلام" description="يُستخدم تلقائياً في كل طلب." readOnly>
            {!pickup ? 'لم يحدده فريق شهم بعد' : pickup.active ? 'محدد على الخريطة (اسم المنطقة غير متاح من الخادم بعد)' : 'موقع الاستلام متوقف حالياً'}
          </SettingsRow>
          {hasMappablePickup(pickup) && (
            <div className="px-5 pb-5 pt-1">
              <BaseMap className="h-44" center={{ lat: pickup.lat, lng: pickup.lng }} zoom={15} label="موقع الاستلام">
                <Marker position={[pickup.lat, pickup.lng]} icon={merchantIcon()} title="موقع الاستلام" />
              </BaseMap>
            </div>
          )}
        </SettingsSection>

        <SettingsSection title="الحساب والأمان" icon={<UserCog className="h-5 w-5" />}>
          <SettingsRow label="اسم المستخدم" readOnly>
            <span dir="ltr">{account.username}</span>
          </SettingsRow>
          {account.userNumber && (
            <SettingsRow label="رقم المستخدم" description="رقم ثابت يحدده شهم لحسابك؛ اذكره عند التواصل مع الدعم." readOnly>
              <span dir="ltr">{account.userNumber}</span>
            </SettingsRow>
          )}
        </SettingsSection>

        <SettingsSection title="تسجيل الخروج" icon={<LogOut className="h-5 w-5" />}>
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-muted">ينهي جلستك في خادم شهم على هذا المتصفح، وتعود إلى صفحة دخول التاجر.</p>
            <Button variant="danger" icon={<LogOut className="h-4 w-4" />} onClick={() => setConfirming(true)} className="min-h-11 w-full sm:w-auto">
              تسجيل الخروج
            </Button>
          </div>
        </SettingsSection>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await backend.client.signOut();
          navigate('/merchant/connect', { replace: true });
          return true;
        }}
        title="تأكيد تسجيل الخروج"
        description="هل أنت متأكد أنك تريد تسجيل الخروج من خادم شهم؟"
        cancelLabel="إلغاء"
        confirmLabel="تسجيل الخروج"
        variant="danger"
      />
    </div>
  );
}
