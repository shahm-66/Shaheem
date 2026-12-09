import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { merchantBlocker } from '@/application/externalDelivery';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { useBackend } from '@/app/backend';
import { cn } from '@/shared/lib/cn';
import { fieldMessageId } from '@/shared/components/ui/Field';
import { Button, Field, Input } from '@/shared/components/ui';
import { readFailureMessage } from '../live/merchants/messages';
import { useAdminRead } from '../live/merchants/useAdminRead';

interface Props {
  merchant: AdminMerchantView | null;
  onChoose: (merchant: AdminMerchantView | null) => void;
  error?: string;
}

/** A bounded server search. Only selecting a result sets the branch. */
export function MerchantCombobox({ merchant, onChoose, error }: Props) {
  const port = useBackend()!.adminMerchants;
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const listId = `${id}-results`;
  const name = merchant?.storeName ?? '';
  const typed = query === name ? '' : query.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(typed), 250);
    return () => window.clearTimeout(timer);
  }, [typed]);

  const { state, reload } = useAdminRead(async () => {
    const reply = await port.directory({ q: search, status: 'active', page: 1, pageSize: 25 });
    return reply.ok ? { ok: true, value: { search, items: reply.value.items.filter((m) => m.active && m.loginActive) } } : reply;
  }, search);
  const matchesSearch = state.status === 'ok' && state.value.search === typed;
  const options = matchesSearch ? state.value.items : [];
  const loading = state.status === 'loading' || search !== typed || (state.status === 'ok' && !matchesSearch);

  const choose = (selected: AdminMerchantView) => {
    setQuery(selected.storeName);
    setOpen(false);
    setActive(-1);
    onChoose(selected);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setQuery(name);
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
          value={query}
          autoComplete="off"
          onFocus={() => { setOpen(true); setActive(-1); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(-1); if (merchant) onChoose(null); }}
          onBlur={() => { setOpen(false); if (merchant) setQuery(name); }}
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
            {!loading && state.status === 'ok' && !options.length && <p role="status" className="px-3 py-2 text-sm">لا يوجد تجار مطابقون.</p>}
          </div>
        )}
      </div>
      {state.status === 'failed' && !loading && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
          <span>{readFailureMessage(state.failure)}</span>
          <Button variant="ghost" size="sm" onClick={() => { reload(); setOpen(true); }}>إعادة المحاولة</Button>
        </div>
      )}
    </Field>
  );
}
