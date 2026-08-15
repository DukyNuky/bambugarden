import { useState } from 'react';

export type Series = { key: string; label: string; color: string };
export type BarDatum = { label: string; values: Record<string, number> };

type Props = {
  data: BarDatum[];
  series: Series[];
  /** Formatiert den Wert im Tooltip und an der Achse. */
  format?: (value: number) => string;
  height?: number;
};

const PAD_LEFT = 42;
const PAD_BOTTOM = 26;
const PAD_TOP = 10;
const SEGMENT_GAP = 2;

/** "Schöne" Achsenobergrenze, damit die Beschriftung runde Zahlen zeigt. */
function niceMax(value: number): number {
  if (value <= 0) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/**
 * Gestapelte Balken als reines SVG. Bewusst ohne Chart-Bibliothek: die App
 * braucht genau diese eine Form, und so bleibt das Bundle klein.
 */
export default function BarChart({ data, series, format = (v) => String(v), height = 200 }: Props) {
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);

  const totals = data.map((d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0));
  const max = niceMax(Math.max(...totals, 0));
  const width = 640;
  const plotWidth = width - PAD_LEFT - 8;
  const plotHeight = height - PAD_TOP - PAD_BOTTOM;
  const slot = data.length ? plotWidth / data.length : plotWidth;
  const barWidth = Math.min(34, slot * 0.62);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    value: max * fraction,
    y: PAD_TOP + plotHeight - fraction * plotHeight,
  }));

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label="Balkendiagramm"
      >
        {ticks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={PAD_LEFT}
              x2={width - 8}
              y1={tick.y}
              y2={tick.y}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text x={PAD_LEFT - 8} y={tick.y + 4} textAnchor="end" fontSize={10.5} fill="var(--text-faint)">
              {format(Math.round(tick.value))}
            </text>
          </g>
        ))}

        {data.map((datum, index) => {
          const x = PAD_LEFT + index * slot + (slot - barWidth) / 2;
          let cursor = PAD_TOP + plotHeight;

          return (
            <g
              key={datum.label}
              onMouseEnter={(event) =>
                setHover({ index, x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY })
              }
              onMouseMove={(event) =>
                setHover({ index, x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY })
              }
              onMouseLeave={() => setHover(null)}
            >
              {/* Unsichtbare, breite Trefferfläche — Balken sind zu schmal zum Zielen. */}
              <rect
                x={PAD_LEFT + index * slot}
                y={PAD_TOP}
                width={slot}
                height={plotHeight}
                fill={hover?.index === index ? 'var(--panel)' : 'transparent'}
                opacity={0.5}
              />

              {series.map((serie, serieIndex) => {
                const value = datum.values[serie.key] ?? 0;
                if (value <= 0) return null;

                const rawHeight = (value / max) * plotHeight;
                const gap = serieIndex > 0 ? SEGMENT_GAP : 0;
                const barHeight = Math.max(rawHeight - gap, 1);
                cursor -= rawHeight;

                return (
                  <rect
                    key={serie.key}
                    x={x}
                    y={cursor + gap}
                    width={barWidth}
                    height={barHeight}
                    rx={serieIndex === series.length - 1 || value === totals[index] ? 4 : 0}
                    fill={serie.color}
                  />
                );
              })}

              <text
                x={PAD_LEFT + index * slot + slot / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize={10.5}
                fill="var(--text-faint)"
              >
                {datum.label}
              </text>
            </g>
          );
        })}

        <line
          x1={PAD_LEFT}
          x2={width - 8}
          y1={PAD_TOP + plotHeight}
          y2={PAD_TOP + plotHeight}
          stroke="var(--border-strong)"
          strokeWidth={1}
        />
      </svg>

      {hover && (
        <div
          style={{
            position: 'absolute',
            left: Math.min(hover.x + 12, 480),
            top: Math.max(hover.y - 10, 0),
            background: 'var(--panel)',
            border: '1px solid var(--border-strong)',
            borderRadius: 6,
            padding: '7px 10px',
            fontSize: 12,
            pointerEvents: 'none',
            boxShadow: 'var(--shadow)',
            zIndex: 5,
            whiteSpace: 'nowrap',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 3 }}>{data[hover.index].label}</div>
          {series.map((serie) => (
            <div key={serie.key} className="row" style={{ gap: 7, fontSize: 11.5 }}>
              <span
                style={{ width: 8, height: 8, borderRadius: 2, background: serie.color, flexShrink: 0 }}
              />
              <span className="muted">{serie.label}</span>
              <span className="spacer" />
              <strong>{format(data[hover.index].values[serie.key] ?? 0)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChartLegend({ series }: { series: Series[] }) {
  return (
    <div className="row row-wrap" style={{ gap: 14 }}>
      {series.map((serie) => (
        <span key={serie.key} className="row" style={{ gap: 6, fontSize: 12 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, background: serie.color }} />
          <span className="muted">{serie.label}</span>
        </span>
      ))}
    </div>
  );
}
