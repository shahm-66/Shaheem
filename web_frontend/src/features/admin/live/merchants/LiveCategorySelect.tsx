import { useBackend } from '@/app/backend';
import { Select } from '@/shared/components/ui';
import { readFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';

/**
 * Business category from the live catalogue (`GET /admin/merchant-categories`): the selectable codes in
 * catalogue order. A stored legacy or null value is offered once as «الإبقاء على …» so an unrelated edit
 * keeps it (the server preserves an unchanged legacy code); it is never offered for a new branch.
 */
export function LiveCategorySelect({
  id,
  value,
  stored,
  storedLabel,
  onChange,
  invalid,
}: {
  id: string;
  value: string | null;
  /** The branch's stored code when editing (may be legacy or null); undefined when creating. */
  stored?: string | null;
  storedLabel?: string | null;
  onChange: (code: string | null) => void;
  invalid?: boolean;
}) {
  const backend = useBackend();
  const categories = useAdminRead(() => backend!.adminMerchants.categories(), 'categories');
  if (categories.state.status === 'failed') {
    return <p role="alert" className="text-sm text-red-800">{readFailureMessage(categories.state.failure)} <button type="button" className="font-bold underline" onClick={() => categories.reload()}>إعادة المحاولة</button></p>;
  }
  const options = categories.state.status === 'ok' ? categories.state.value.filter((c) => c.selectable) : [];
  const keepStored = stored !== undefined && !options.some((c) => c.code === stored);
  const KEEP = '__keep__';
  const selected = value === null ? (keepStored && stored === null ? KEEP : '') : keepStored && value === stored ? KEEP : value;
  return (
    <Select
      id={id}
      value={selected ?? ''}
      disabled={categories.state.status === 'loading'}
      aria-invalid={invalid}
      onChange={(e) => onChange(e.target.value === KEEP ? (stored ?? null) : e.target.value || null)}
    >
      <option value="" disabled>{categories.state.status === 'loading' ? 'جارٍ تحميل الفئات…' : 'اختر فئة النشاط'}</option>
      {keepStored && <option value={KEEP}>{stored === null ? 'الإبقاء على: غير مصنّف' : `الإبقاء على: ${storedLabel ?? stored} (فئة سابقة)`}</option>}
      {options.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
    </Select>
  );
}
