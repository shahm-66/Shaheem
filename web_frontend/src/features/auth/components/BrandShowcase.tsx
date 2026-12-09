import type { ReactNode } from 'react';
import { Logo } from '@/shared/components/Logo';
import { LOGIN_SLOGAN, LOGIN_TITLE } from './LoginBrand';

/**
<<<<<<< HEAD
 * Left brand panel: logo, «DELIVERY» and the unvocalized tagline, centred on both axes.
=======
 * Left brand panel: logo, «DELIVERY» tucked beneath it and the unvocalized tagline, centred on both axes
 * (owner, 2026-12-08, D-A108). Both lines use the forest `secondary` colour for contrast across the gradient.
>>>>>>> origin/merge/yousef-omar
 * The driving SHAHM car is part of `background` (`ShahmDeliveryCar`).
 * `background` is a decorative layer behind the content; `overlay` hosts preview-only controls.
 */
export function BrandShowcase({ background, overlay }: { background: ReactNode; overlay?: ReactNode }) {
  return (
    <section aria-label="شهم" className="relative hidden overflow-hidden bg-gradient-to-b from-cream to-cream-dark md:flex md:items-center md:justify-center">
      {background}
      {overlay}
<<<<<<< HEAD
      {/* Lockup (owner 2026-12-03): «DELIVERY» tucked right under «SHAHM» (pulled into the logo's transparent bottom
          margin) in smaller heavy italic capitals, the tagline directly below; both in the reference artwork's green. */}
      <div className="relative flex max-w-md flex-col items-center px-10 py-16 text-center">
        <Logo className="h-[min(9.5rem,25vh)] motion-safe:animate-rise lg:h-[min(12rem,25vh)]" />
        <h2 dir="ltr" className="-mt-3 text-2xl font-extrabold uppercase italic leading-none tracking-wide text-lockup-delivery motion-safe:animate-rise motion-safe:[animation-delay:120ms] lg:-mt-4 lg:text-3xl lg:leading-none">
          {LOGIN_TITLE}
        </h2>
        <p className="mt-2 max-w-sm text-balance text-lg font-bold leading-relaxed text-lockup-delivery motion-safe:animate-fade motion-safe:[animation-delay:220ms] lg:text-xl lg:leading-relaxed">
=======
      {/* Lockup: «DELIVERY» pulled into the logo's transparent bottom margin, in heavy italic capitals, then the tagline ~8px below. */}
      <div className="relative flex max-w-md flex-col items-center px-10 py-16 text-center">
        <Logo className="h-32 motion-safe:animate-rise lg:h-40" />
        <h2 lang="en" dir="ltr" className="-mt-3 text-2xl font-extrabold uppercase italic leading-none tracking-wide text-secondary motion-safe:animate-rise motion-safe:[animation-delay:120ms] lg:-mt-4 lg:text-3xl lg:leading-none">
          {LOGIN_TITLE}
        </h2>
        <p className="mt-2 max-w-sm text-balance text-lg font-bold leading-relaxed text-secondary motion-safe:animate-fade motion-safe:[animation-delay:220ms] lg:text-xl lg:leading-relaxed">
>>>>>>> origin/merge/yousef-omar
          {LOGIN_SLOGAN}
        </p>
      </div>
    </section>
  );
}
