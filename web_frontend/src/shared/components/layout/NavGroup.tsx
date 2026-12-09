import { useEffect, useId, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/** A route link in the sidebar (top level or inside a group). */
export interface ShellNavLink {
  kind?: 'link';
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: ReactNode;
}

/** A collapsible sidebar group: the parent only expands/collapses; each child is an existing route. */
export interface ShellNavGroup {
  kind: 'group';
  label: string;
  icon: LucideIcon;
  children: ShellNavLink[];
}

const BASE = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300';

export const navItemClass = (active: boolean) => cn(BASE, active ? 'bg-primary text-white shadow-sm' : 'text-ink-soft hover:bg-cream-dark');

/** Same rule as `NavLink`: exact match for `end`, otherwise the route or anything below it. */
export const isLinkActive = (pathname: string, link: Pick<ShellNavLink, 'to' | 'end'>) =>
  pathname === link.to || (!link.end && pathname.startsWith(`${link.to}/`));

export function NavLinkItem({ item, onNavigate, nested }: { item: ShellNavLink; onNavigate?: () => void; nested?: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} onClick={onNavigate} className={({ isActive }) => cn(navItemClass(isActive), nested && 'min-h-10 font-semibold')}>
      <Icon className={cn('shrink-0', nested ? 'h-4 w-4' : 'h-[18px] w-[18px]')} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.badge}
    </NavLink>
  );
}

/**
 * Collapsible sidebar group (D-A112, from Omar's `ba0687e`; used for «الكباتن»). The parent is a disclosure button
 * (`aria-expanded` / `aria-controls`), never a page. It opens by itself whenever one of its child
 * routes becomes active, and is marked (light tint) while a child is active and the group is
 * collapsed. Children are indented and stay inside the sidebar width. Presentation only: which
 * links exist and who may see them is decided by the layout and the route guards.
 */
export function NavGroupItem({ group, onNavigate }: { group: ShellNavGroup; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const childActive = group.children.some((c) => isLinkActive(pathname, c));
  const [open, setOpen] = useState(childActive);
  const listId = useId();
  const Icon = group.icon;

  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive, pathname]);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className={cn(BASE, childActive ? 'bg-primary-50 text-primary' : 'text-ink-soft hover:bg-cream-dark')}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{group.label}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:duration-150', open && 'rotate-180')} aria-hidden />
      </button>
      <ul id={listId} hidden={!open} aria-label={group.label} className="mt-1 space-y-1 border-s-2 border-cream-dark ps-2 ms-5 motion-safe:animate-[fade_150ms_ease-out]">
        {group.children.map((child) => (
          <li key={child.to}>
            <NavLinkItem item={child} onNavigate={onNavigate} nested />
          </li>
        ))}
      </ul>
    </>
  );
}
