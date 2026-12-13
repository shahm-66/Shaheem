import { useState } from 'react';
import { useAppStore } from '@/app/state';
import { checkRating } from '@/application/adminCaptains';
import type { Captain } from '@/domain/types';
import { Button } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';
import { CaptainRatingFields } from './CaptainRatingFields';

/**
 * The Captain's current rating out of 5, set by Admin (owner decision 2026-12-02; one value, not an
 * average of trips or merchants). The value is shown to the Captain on their account; every change
 * is audited with before/after, actor and time. Admin notes stay internal (never shown to the
 * Captain or any Merchant). Used in the Captain drawer and the row «تقييم» dialog.
 */
export function CaptainRatingForm({ captain, onSaved }: { captain: Captain; onSaved?: () => void }) {
  const rateCaptain = useAppStore((s) => s.rateCaptain);
  const [text, setText] = useState(captain.rating === undefined ? '' : String(captain.rating));
  const [notes, setNotes] = useState(captain.adminNotes ?? '');

  const save = () => {
    const check = checkRating(text);
    if (!check.ok) return; // The field already says why.
    if (reportResult(rateCaptain(captain.id, check.rating ?? undefined, notes), 'تم حفظ التقييم')) onSaved?.();
  };

  return (
    <div className="space-y-3">
      <CaptainRatingFields text={text} onText={setText} notes={notes} onNotes={setNotes} />
      <Button size="sm" variant="outline" onClick={save}>حفظ التقييم</Button>
    </div>
  );
}
