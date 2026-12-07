import { useEffect, useId, useRef, useState } from 'react';
import { filterOptions, type SearchOption } from '../utils/search-options';

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SearchOption[];
  light: boolean;
  /** Classes for the closed field, so it matches the form's other inputs. */
  className: string;
  /** Shown muted in the closed field while nothing is picked. */
  placeholder?: string;
  /** Accessible names and texts, e.g. "Search regions", "Regions", "No region matches". */
  searchLabel: string;
  searchPlaceholder: string;
  listLabel: string;
  emptyText: string;
  /** Render labels in monospace (codes such as region names). */
  monoLabel?: boolean;
}

/**
 * Compact searchable chooser: a field that opens a small panel with a search box
 * and a short scrollable list. Type to filter, arrow keys to move, Enter to pick,
 * Escape to close. Plain React, no dependency, no animation. Used for regions and
 * for the SSO account and role lists.
 */
export function SearchSelect({
  id,
  value,
  onChange,
  options,
  light,
  className,
  placeholder,
  searchLabel,
  searchPlaceholder,
  listLabel,
  emptyText,
  monoLabel = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const matches = filterOptions(query, options);
  const activeValue = matches[Math.min(active, matches.length - 1)]?.value;
  const selected = options.find((o) => o.value === value);

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (refocus) triggerRef.current?.focus();
  };
  const pick = (v: string) => {
    onChange(v);
    close(true);
  };

  // Close on a click outside. Escape is handled natively on the panel and stopped
  // there, so it closes only this list and not the dialog around it.
  useEffect(() => {
    if (!open) return;
    const shut = () => {
      setOpen(false);
      setQuery('');
    };
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) shut();
    };
    const panel = panelRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      shut();
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    panel?.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      panel?.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Keep the highlighted row visible while moving with the arrow keys.
  useEffect(() => {
    if (!open || activeValue === undefined) return;
    document.getElementById(listId + '-' + activeValue)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeValue, listId]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault(); // never submit the surrounding form from here
      if (activeValue !== undefined) pick(activeValue);
    }
  };

  const panel = light ? 'bg-white border-slate-200 shadow-lg' : 'bg-slate-800 border-slate-600 shadow-2xl';
  const search = light
    ? 'bg-white border-slate-200 text-slate-700 placeholder:text-slate-400 focus:border-blue-400'
    : 'bg-slate-700 border-slate-600 text-white placeholder:text-slate-400 focus:border-blue-500';
  const muted = 'text-slate-400';

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            close(false);
            return;
          }
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen(true);
        }}
        className={className + ' flex items-center justify-between gap-2 text-left'}
      >
        <span className="truncate">
          {selected ? (
            <>
              {selected.label}
              {selected.hint && <span className={'ml-2 ' + muted}>{selected.hint}</span>}
            </>
          ) : value ? (
            value
          ) : (
            <span className={muted}>{placeholder}</span>
          )}
        </span>
        <span aria-hidden="true" className={muted}>
          &#9662;
        </span>
      </button>

      {open && (
        <div ref={panelRef} className={'absolute left-0 right-0 top-full mt-1 z-50 rounded-lg border p-1.5 ' + panel}>
          <input
            // Opening the list is an explicit action, so moving focus into the search is expected.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            type="text"
            role="combobox"
            aria-label={searchLabel}
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeValue !== undefined ? listId + '-' + activeValue : undefined}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className={'w-full border rounded-md px-2 py-1 text-xs focus:outline-none ' + search}
          />
          <ul id={listId} role="listbox" aria-label={listLabel} className="mt-1 max-h-48 overflow-y-auto text-xs">
            {matches.length === 0 && <li className={'px-2 py-1 ' + muted}>{emptyText}</li>}
            {matches.map((o) => {
              const isActive = o.value === activeValue;
              const isSelected = o.value === value;
              return (
                // Mouse users click a row; keyboard users use the search box's arrow keys and Enter.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <li
                  key={o.value}
                  id={listId + '-' + o.value}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o.value)}
                  className={
                    'flex justify-between gap-2 px-2 py-1 rounded cursor-pointer ' +
                    (isActive ? (light ? 'bg-blue-50 text-blue-700' : 'bg-blue-500/20 text-white') : light ? 'text-slate-700' : 'text-slate-200') +
                    (isSelected ? ' font-semibold' : '')
                  }
                >
                  <span className={'truncate' + (monoLabel ? ' font-mono' : '')}>{o.label}</span>
                  {o.hint && <span className={'truncate ' + (isActive ? '' : muted)}>{o.hint}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
