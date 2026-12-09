import { Logo } from '@/shared/components/Logo';
import { LOGIN_SLOGAN, LOGIN_TITLE } from './LoginBrand';

/** Form heading. The logo, title and tagline show here only on mobile, where the brand panel is hidden. */
export function LoginHeader() {
  return (
    <header className="mb-5 md:mb-8">
      <div className="mb-4 md:hidden">
<<<<<<< HEAD
        {/* Same lockup as the desktop panel: «DELIVERY» centred right under the logo, tagline in the same green. */}
        <div className="inline-flex flex-col items-center">
          <Logo className="h-[3.375rem]" />
          <p dir="ltr" className="-mt-1 text-base font-extrabold uppercase italic leading-none tracking-wide text-lockup-delivery">{LOGIN_TITLE}</p>
        </div>
        <p className="mt-1.5 text-balance text-base font-bold leading-relaxed text-lockup-delivery">{LOGIN_SLOGAN}</p>
=======
        {/* Same lockup as the desktop panel (D-A108): «DELIVERY» centred under the logo, tagline below, forest colour. */}
        <div className="inline-flex flex-col items-center">
          <Logo className="h-[3.375rem]" />
          <p lang="en" dir="ltr" className="-mt-1 text-base font-extrabold uppercase italic leading-none tracking-wide text-secondary">{LOGIN_TITLE}</p>
        </div>
        <p className="mt-1.5 text-balance text-base font-bold leading-relaxed text-secondary">{LOGIN_SLOGAN}</p>
>>>>>>> origin/merge/yousef-omar
      </div>
      <h1 className="text-[1.75rem] font-extrabold leading-tight text-ink">تسجيل الدخول</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">أدخل بيانات حسابك للمتابعة.</p>
    </header>
  );
}
