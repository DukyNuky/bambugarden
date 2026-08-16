import { useId } from 'react';

type Props = {
  /** 0–100 */
  value: number;
  size?: number;
  stroke?: number;
  /** Große Zahl in der Mitte; ohne Angabe steht dort der Prozentwert. */
  label?: React.ReactNode;
  sub?: React.ReactNode;
  /** Färbt den Bogen: laufend grün, pausiert gelb, Fehler rot. */
  tone?: 'accent' | 'warn' | 'danger' | 'muted';
};

const TONES: Record<string, [string, string]> = {
  accent: ['#00ae42', '#4fe08b'],
  warn: ['#f0a02c', '#ffd27a'],
  danger: ['#e5484d', '#ff9294'],
  muted: ['#55555f', '#7a7a86'],
};

/** Fortschritt als Ring — die Kopfzahl jeder Druckerkachel. */
export default function ProgressRing({
  value,
  size = 128,
  stroke = 10,
  label,
  sub,
  tone = 'accent',
}: Props) {
  const gradientId = useId();
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const [from, to] = TONES[tone] ?? TONES.accent;

  return (
    <div className="progress-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--panel)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(circumference * clamped) / 100} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray 0.7s cubic-bezier(0.4, 0, 0.2, 1)' }}
        />
      </svg>
      <div className="progress-ring-center">
        <div className="progress-ring-value">
          {label ?? (
            <>
              {Math.round(clamped)}
              <span className="progress-ring-unit">%</span>
            </>
          )}
        </div>
        {sub && <div className="progress-ring-sub">{sub}</div>}
      </div>
    </div>
  );
}
