<<<<<<< HEAD
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Search, Store, X } from 'lucide-react';
import { filterMerchants, merchantBlocker, type ExternalMerchantOption } from '@/application/externalDelivery';
import { Input } from '@/shared/components/ui';
import { cn } from '@/shared/lib/cn';

interface Props {
  id?: string;
  merchants: readonly ExternalMerchantOption[];
  value: string;
  onChange: (merchantId: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
  describedBy?: string;
}

/**
 * One searchable Merchant selector (owner 2026-12-08 §5: no separate search box + dropdown). Type to
 * filter the server's Merchants, then choose with the mouse or the keyboard (↑ ↓ Enter, Esc). Typing
 * never selects by itself; the first match is never chosen silently.
 */
export function MerchantCombobox({ id, merchants, value, onChange, onBlur, invalid, describedBy }: Props) {
  const selected = merchants.find((m) => m.merchantId === value) ?? null;
  const [query, setQuery] = useState(selected?.storeName ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();

  // Keep the text in step with the selection (a reset elsewhere clears it too).
  useEffect(() => setQuery(selected?.storeName ?? ''), [selected]);

  const typed = query.trim() !== (selected?.storeName ?? '') ? query : '';
  const options = useMemo(() => filterMerchants(merchants, typed), [merchants, typed]);

  const choose = (m: ExternalMerchantOption) => {
    setOpen(false);
    setQuery(m.storeName);
    onChange(m.merchantId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') return setOpen(false);
    if (e.key === 'ArrowDown' && !open) return setOpen(true);
    if (!open || options.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + options.length) % options.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) choose(options[active]); }
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="ps-9 pe-9"
        placeholder="ابحث باسم المتجر واختره"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => { setOpen(false); setQuery(selected?.storeName ?? ''); onBlur?.(); }, 150)}
        onKeyDown={onKeyDown}
        autoComplete="off"
      />
      {value && (
        <button
          type="button"
          aria-label="مسح اختيار التاجر"
          className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
          onClick={() => { setQuery(''); onChange(''); }}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
      {open && (
        <ul id={listId} role="listbox" aria-label="التجار" className="absolute inset-x-0 top-full z-[1100] mt-1 max-h-72 overflow-y-auto rounded-xl border border-cream-deep bg-white py-1 shadow-pop">
          {options.map((m, i) => {
            const blocker = merchantBlocker(m);
            return (
              <li
                key={m.merchantId}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={m.merchantId === value}
                onMouseDown={(e) => { e.preventDefault(); choose(m); }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-start gap-3 px-4 py-2.5', i === active && 'bg-cream')}
              >
                <Store className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-ink">{m.storeName}</span>
                  {blocker && <span className="block truncate text-xs text-amber-800">{blocker}</span>}
                </span>
              </li>
            );
          })}
          {options.length === 0 && <li className="px-4 py-3 text-sm text-ink-muted">لا يوجد تاجر بهذا الاسم.</li>}
        </ul>
      )}
    </div>
=======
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
>>>>>>> origin/merge/yousef-omar
  );
}
