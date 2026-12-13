import { TABLE_PAGE_SIZE } from '@/application/tablePage';
import { useId, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { merchantBlocker } from '@/application/externalDelivery';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { useBackend } from '@/app/backend';
import { cn } from '@/shared/lib/cn';
import { fieldMessageId } from '@/shared/components/ui/Field';
import { Button, Field, Input } from '@/shared/components/ui';
import { SEARCH_ONLY_MIN_LENGTH, useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { readFailureMessage } from '../live/merchants/messages';
import { useAdminRead } from '../live/merchants/useAdminRead';

interface Props {
  merchant: AdminMerchantView | null;
  onChoose: (merchant: AdminMerchantView) => void;
  error?: string;
}

/**
 * A search-only server field: focusing, opening or a short text sends nothing. The server is asked after
 * two characters and a short pause, or on Enter. Only selecting a result changes the branch, so the
 * current one (and its area and quote) stays while the Admin looks for another; leaving restores its name.
 */
export function MerchantCombobox({ merchant, onChoose, error }: Props) {
  const port = useBackend()!.adminMerchants;
  const search = useSearchTerm({ minLength: SEARCH_ONLY_MIN_LENGTH });
  /** True from the first key until a choice, Escape or leaving the field. */
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const listId = `${id}-results`;
  const name = merchant?.storeName ?? '';
  const term = search.term;
  const { state, reload } = useAdminRead(async (signal) => {
    if (!term) return { ok: true, value: { term, items: [] } };
    const reply = await port.directory({ q: term, status: 'active', page: 1, pageSize: TABLE_PAGE_SIZE }, signal);
    return reply.ok ? { ok: true, value: { term, items: reply.value.items.filter((m) => m.active && m.loginActive) } } : reply;
  }, term);
  const current = !!term && !search.pending;
  const matchesSearch = current && state.status === 'ok' && state.value.term === term;
  const options = matchesSearch ? state.value.items : [];
  const idle = !term && !search.pending;
  const loading = !idle && !matchesSearch && !(current && state.status === 'failed');

  const stopEditing = () => { setEditing(false); search.set(''); };

  const choose = (selected: AdminMerchantView) => {
    stopEditing();
    setOpen(false);
    setActive(-1);
    onChoose(selected);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      stopEditing();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!options.length) return;
      const next = event.key === 'ArrowDown' ? (active + 1) % options.length :
        active <= 0 ? options.length - 1 : active - 1;
      setActive(next);
    } else if (event.key === 'Enter' && open && options[active]) {
      event.preventDefault();
      choose(options[active]);
    } else if (event.key === 'Enter' && editing && search.text.trim()) {
      event.preventDefault();
      setOpen(true);
      search.submit();
    }
  };

  return (
    <Field label="التاجر" required htmlFor={id} error={error}>
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-ink-muted" aria-hidden />
        <Input
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          aria-invalid={!!error}
          aria-describedby={error ? fieldMessageId(id) : undefined}
          className="ps-9"
          placeholder="ابحث باسم المتجر واختره"
          value={editing ? search.text : name}
          autoComplete="off"
          onFocus={() => { setOpen(true); setActive(-1); }}
          onChange={(e) => { setEditing(true); search.setText(e.target.value); setOpen(true); setActive(-1); }}
          onBlur={() => { setOpen(false); if (merchant) stopEditing(); }}
          onKeyDown={onKeyDown}
        />
        {open && (
          <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-xl border border-cream-deep bg-white shadow-pop">
            <ul id={listId} role="listbox" aria-busy={loading} aria-label="نتائج البحث عن التجار" className="max-h-64 overflow-y-auto">
              {options.map((option, index) => (
                <li
                  id={`${listId}-${index}`}
                  key={option.merchantId}
                  role="option"
                  aria-selected={option.merchantId === merchant?.merchantId}
                  className={cn('cursor-pointer px-3 py-2.5', active === index && 'bg-cream')}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => choose(option)}
                  onPointerMove={() => setActive(index)}
                >
                  <span className="block text-sm font-bold">{option.storeName}</span>
                  {option.pickupAreaLabel && <span className="block text-xs text-ink-muted">{option.pickupAreaLabel}</span>}
                  {merchantBlocker(option) && <span className="block text-xs text-amber-800">{merchantBlocker(option)}</span>}
                </li>
              ))}
            </ul>
            {loading && <p role="status" className="px-3 py-2 text-sm">جارٍ تحميل التجار…</p>}
            {idle && <p role="status" className="px-3 py-2 text-sm text-ink-muted">اكتب حرفين على الأقل للبحث عن تاجر.</p>}
            {matchesSearch && !options.length && <p role="status" className="px-3 py-2 text-sm">لا يوجد تجار مطابقون.</p>}
          </div>
        )}
      </div>
      {current && state.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
          <span>{readFailureMessage(state.failure)}</span>
          <Button variant="ghost" size="sm" onClick={() => { reload(); setOpen(true); }}>إعادة المحاولة</Button>
        </div>
      )}
    </Field>
  );
}
