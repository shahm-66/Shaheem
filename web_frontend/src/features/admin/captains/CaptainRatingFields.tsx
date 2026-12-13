import { Star } from 'lucide-react';
import { checkRating } from '@/application/adminCaptains';
import { Field, Input, Textarea } from '@/shared/components/ui';
import { cn } from '@/shared/lib/cn';

/**
 * The rating inputs shared by the demo and the live Captain screens: presentation only, no store and no
 * request. `text` is the typed rating: blank = not rated, and 0 is a real rating. The stars set whole
 * values; the number field also takes up to two decimals.
 */
export function CaptainRatingFields({ text, onText, notes, onNotes, errors = {}, disabled }: {
  text: string;
  onText: (text: string) => void;
  notes: string;
  onNotes: (notes: string) => void;
  errors?: { rating?: string; notes?: string };
  disabled?: boolean;
}) {
  const check = checkRating(text);
  const rating = check.ok ? check.rating : null;
  const pick = (n: number) => onText(rating === n ? '' : String(n));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="التقييم من 5">
        {/* 0 is a valid rating, distinct from «not rated yet» (owner request 2026-12-02). */}
        <button
          type="button"
          role="radio"
          aria-checked={rating === 0}
          aria-label="0 من 5"
          disabled={disabled}
          onClick={() => pick(0)}
          className={cn('me-1 min-w-9 rounded-lg border px-2 py-1 text-sm font-bold disabled:opacity-50', rating === 0 ? 'border-primary bg-primary-50 text-primary' : 'border-cream-deep text-ink-soft')}
        >
          0
        </button>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} من 5`} disabled={disabled} onClick={() => pick(n)} className="disabled:opacity-50">
            <Star className={cn('h-6 w-6', rating && n <= rating ? 'fill-sand text-sand-dark' : 'text-cream-deep')} />
          </button>
        ))}
      </div>
      <p className="text-sm" aria-live="polite">
        {rating === null ? <span className="text-ink-muted">لم يُقيَّم بعد</span> : <>التقييم: <b dir="ltr">{rating}/5</b></>}
      </p>
      <Field label="التقييم رقماً" optional error={errors.rating ?? (check.ok ? undefined : check.message)} hint="من 0 إلى 5 وبخانتين عشريتين كحد أقصى. اتركه فارغاً إن لم يُقيَّم.">
        <Input value={text} onChange={(e) => onText(e.target.value)} inputMode="decimal" dir="ltr" autoComplete="off" className="rtl:text-right" disabled={disabled} aria-invalid={!!errors.rating || !check.ok} />
      </Field>
      <Field label="ملاحظات إدارية" optional error={errors.notes}>
        <Textarea value={notes} onChange={(e) => onNotes(e.target.value)} placeholder="ملاحظات إدارية داخلية" disabled={disabled} aria-invalid={!!errors.notes} />
      </Field>
      <p className="text-xs text-ink-muted">يظهر التقييم للكابتن في حسابه، ويُسجَّل كل تغيير مع المدير والوقت. الملاحظات الإدارية داخلية ولا تظهر للكابتن أو التاجر.</p>
    </div>
  );
}
