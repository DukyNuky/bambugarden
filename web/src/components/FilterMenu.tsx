import { useEffect, useRef, useState } from 'react';
import { IconChevronDown, IconClose } from './Icons';

export type FilterOption<V extends string> = {
  value: V;
  /** Text im Menü. */
  label: string;
  /** Kurzer Text auf dem Knopf, wenn diese Auswahl aktiv ist. */
  chip?: string;
  hint?: string;
  /** Wie viele Modelle bei dieser Auswahl übrig blieben. */
  count: number;
};

type Props<V extends string> = {
  icon: React.ReactNode;
  /** Beschriftung, solange nichts gewählt ist. */
  label: string;
  value: V;
  /** Die Auswahl, die „kein Filter“ bedeutet. */
  neutral: V;
  options: FilterOption<V>[];
  onChange: (value: V) => void;
  footer?: React.ReactNode;
};

/** Filterknopf mit Auswahlmenü: grün, sobald etwas gewählt ist, mit × zum Zurücksetzen. */
export default function FilterMenu<V extends string>({
  icon,
  label,
  value,
  neutral,
  options,
  onChange,
  footer,
}: Props<V>) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const active = value !== neutral;
  const current = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(next: V) {
    onChange(next);
    setOpen(false);
  }

  return (
    <div className="filter" ref={wrap}>
      <div className={`filter-chip${active ? ' on' : ''}${open ? ' open' : ''}`}>
        <button
          type="button"
          className="filter-chip-main"
          onClick={() => setOpen((current) => !current)}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          {icon}
          <span>{active ? current?.chip ?? current?.label : label}</span>
          {!active && <IconChevronDown size={13} />}
        </button>
        {active && (
          <button
            type="button"
            className="filter-chip-clear"
            onClick={() => pick(neutral)}
            aria-label={`${label}-Filter entfernen`}
            title="Filter entfernen"
          >
            <IconClose size={12} />
          </button>
        )}
      </div>

      {open && (
        <div className="filter-menu" role="menu" aria-label={`${label} filtern`}>
          {options.map((option) => {
            const checked = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                className={`filter-option${checked ? ' on' : ''}`}
                onClick={() => pick(option.value)}
              >
                <span className="filter-radio" aria-hidden="true" />
                <span className="filter-option-text">
                  <span>{option.label}</span>
                  {option.hint && <span className="filter-option-hint">{option.hint}</span>}
                </span>
                <span className="filter-option-count">{option.count}</span>
              </button>
            );
          })}
          {footer && <div className="filter-menu-foot">{footer}</div>}
        </div>
      )}
    </div>
  );
}
