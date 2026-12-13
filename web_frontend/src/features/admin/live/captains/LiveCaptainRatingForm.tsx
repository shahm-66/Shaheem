import { useEffect, useRef, useState } from 'react';
import { useBackend } from '@/app/backend';
import { checkRating, MAX_CAPTAIN_NOTES_LENGTH, type AdminCaptainDetailView, type CaptainRatingDraft } from '@/application/adminCaptains';
import { CaptainRatingFields } from '@/features/admin/captains/CaptainRatingFields';
import { Button } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { fieldMessage } from '../merchants/messages';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import { captainWriteMessage } from './messages';

const asText = (c: AdminCaptainDetailView) => (c.rating === null ? '' : String(c.rating));

/**
 * The one live rating form (`PUT /admin/captains/{id}/rating`), used by the row star and the drawer.
 * The server sets both fields to what it receives, so the form only opens on a full detail read: the
 * notes are never blanked by someone who only meant to change the stars. A lost answer locks the
 * fields and retries the same key and body.
 */
export function LiveCaptainRatingForm({ captain, onSaved }: {
  captain: AdminCaptainDetailView;
  onSaved: (next: AdminCaptainDetailView, replayed: boolean) => void;
}) {
  const backend = useBackend();
  const attempt = useWriteAttempt<CaptainRatingDraft>();
  const [text, setText] = useState(asText(captain));
  const [notes, setNotes] = useState(captain.notes);
  const [errors, setErrors] = useState<{ rating?: string; notes?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // A newer server value replaces the fields only while the Admin has not edited them.
  const shown = useRef({ text, notes });
  useEffect(() => {
    const previous = shown.current;
    const next = { text: asText(captain), notes: captain.notes };
    shown.current = next;
    setText((current) => (current === previous.text ? next.text : current));
    setNotes((current) => (current === previous.notes ? next.notes : current));
  }, [captain]);

  const locked = saving || attempt.unresolved() !== null;

  const save = async () => {
    if (!backend || saving) return;
    const pending = attempt.unresolved();
    let draft = pending;
    if (!draft) {
      const check = checkRating(text);
      const tooLong = notes.trim().length > MAX_CAPTAIN_NOTES_LENGTH ? fieldMessage('notes_too_long') : undefined;
      setErrors({ notes: tooLong });
      if (!check.ok || tooLong) return;
      draft = { rating: check.rating, notes: notes.trim() };
    }
    setSaving(true);
    setFailure(null);
    const out = await attempt.run(draft, (body, key) => backend.adminCaptains.setRating(captain.userId, body, key));
    setSaving(false);
    if (out.ok) {
      shown.current = { text: asText(out.value), notes: out.value.notes };
      setText(shown.current.text);
      setNotes(shown.current.notes);
      toast.success('تم حفظ التقييم');
      return onSaved(out.value, out.replayed);
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    if (out.failure.kind === 'invalid') setErrors({ rating: fieldMessage(out.failure.fields.rating), notes: fieldMessage(out.failure.fields.adminNotes) });
    setFailure(captainWriteMessage(out.failure));
  };

  return (
    <div className="space-y-3">
      <CaptainRatingFields text={text} onText={(v) => { setText(v); setErrors((e) => ({ ...e, rating: undefined })); }} notes={notes} onNotes={setNotes} errors={errors} disabled={locked} />
      {failure && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
      <Button size="sm" variant="outline" onClick={() => void save()} loading={saving}>{attempt.unresolved() ? 'إعادة المحاولة' : 'حفظ التقييم'}</Button>
    </div>
  );
}
