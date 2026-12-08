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
  );
}
