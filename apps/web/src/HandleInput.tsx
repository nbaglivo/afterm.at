import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { type HandleSuggestion, handleQuery, suggestHandles } from './handles.ts';

const WAIT_MS = 250;

/**
 * The sign-in handle field, suggesting accounts as people type. Focus stays in
 * the field: arrow keys move through the list, Enter picks, Escape closes.
 * Picking fills the field and never submits. When suggestions fail, it is a
 * plain input.
 */
export function HandleInput({
  value,
  onChange,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const id = useId();
  const [suggestions, setSuggestions] = useState<HandleSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const current = useRef<AbortController>(undefined);
  const input = useRef<HTMLInputElement>(null);

  const stop = () => {
    clearTimeout(timer.current);
    current.current?.abort();
    current.current = undefined;
  };
  useEffect(() => stop, []);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const type = (typed: string) => {
    onChange(typed);
    stop();
    setActive(-1);
    const query = handleQuery(typed);
    if (!query) {
      setSuggestions([]);
      close();
      return;
    }
    timer.current = setTimeout(async () => {
      const controller = new AbortController();
      current.current = controller;
      const found = await suggestHandles(query, controller.signal);
      if (current.current !== controller || document.activeElement !== input.current) return;
      setSuggestions(found);
      setActive(-1);
      setOpen(found.length > 0);
    }, WAIT_MS);
  };

  const pick = (s: HandleSuggestion) => {
    stop();
    onChange(s.handle);
    close();
  };

  const showing = open && suggestions.length > 0;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!showing) return;
    const n = suggestions.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const by = e.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (by > 0 ? 0 : n - 1) : (active + by + n) % n);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(suggestions[active]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  return (
    <span className="handle-combo">
      <input
        ref={input}
        className="input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={`${id}-list`}
        aria-activedescendant={showing && active >= 0 ? `${id}-${active}` : undefined}
        value={value}
        onChange={(e) => type(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          stop();
          close();
        }}
        placeholder={placeholder}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
      />
      {showing && (
        <ul id={`${id}-list`} className="dd-menu handle-menu" role="listbox">
          {suggestions.map((s, i) => (
            <li
              key={s.did}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'dd-opt active' : 'dd-opt'}
              onPointerMove={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
            >
              {s.avatar ? (
                <img className="handle-avatar" src={s.avatar} alt="" />
              ) : (
                <span className="handle-avatar handle-initial" aria-hidden="true">
                  {s.handle.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="dd-opt-text">
                {s.displayName && <span className="dd-opt-name">{s.displayName}</span>}
                <span className="dd-opt-sub">@{s.handle}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
