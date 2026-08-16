import { useEffect, useRef, useState } from 'react';

const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Zählt beim ersten Erscheinen auf den Zielwert hoch. Rein dekorativ — wer
 * Bewegung abbestellt hat, bekommt sofort die Endzahl.
 */
export function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(REDUCED ? target : 0);
  const started = useRef<number | null>(null);

  useEffect(() => {
    if (REDUCED || !Number.isFinite(target)) {
      setValue(target);
      return;
    }

    let frame = 0;
    started.current = null;

    const step = (now: number) => {
      if (started.current === null) started.current = now;
      const progress = Math.min((now - started.current) / duration, 1);
      // Ease-out: schneller Start, ruhiges Auslaufen auf der Endzahl.
      setValue(target * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return value;
}

type Props = {
  icon: React.ReactNode;
  label: string;
  value: number;
  /** Formatiert den (während der Animation gebrochenen) Zahlenwert. */
  format?: (value: number) => string;
  unit?: string;
  hint?: React.ReactNode;
  tone?: 'accent' | 'info' | 'warn' | 'violet';
};

/** Eine „imposante Zahl“ der Startseite. */
export default function FactTile({ icon, label, value, format, unit, hint, tone = 'accent' }: Props) {
  const animated = useCountUp(value);
  const shown = format ? format(animated) : Math.round(animated).toLocaleString('de-DE');

  return (
    <div className={`fact fact-${tone}`}>
      <div className="fact-icon">{icon}</div>
      <div className="fact-label">{label}</div>
      <div className="fact-value">
        {shown}
        {unit && <span className="fact-unit">{unit}</span>}
      </div>
      {hint && <div className="fact-hint">{hint}</div>}
    </div>
  );
}
