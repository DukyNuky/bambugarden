import type { AmsTray } from '../lib/api';
import { colorName, isDark } from '../lib/colors';

/**
 * Filamentrolle als Ring: der farbige Bogen zeigt den Restbestand, die Nabe
 * die Farbe. Meldet der Drucker keinen Füllstand (`remain < 0`, typisch bei
 * Rollen ohne RFID), bleibt der Ring geschlossen.
 */
export function Spool({ tray, size = 46 }: { tray: AmsTray; size?: number }) {
  const stroke = Math.max(4, Math.round(size * 0.13));
  const radius = (size - stroke) / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const known = tray.remain >= 0;
  const fraction = known ? Math.max(0, Math.min(100, tray.remain)) / 100 : 1;
  const empty = tray.type === 'leer' || tray.type === '';

  return (
    <div
      className={`spool-ring${tray.active ? ' active' : ''}${empty ? ' empty' : ''}`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--panel-hover)"
          strokeWidth={stroke}
        />
        {!empty && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={tray.color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${circumference * fraction} ${circumference}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dasharray 0.6s ease' }}
          />
        )}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={Math.max(3, radius - stroke - 1)}
          fill={empty ? 'transparent' : tray.color}
          stroke={isDark(tray.color) ? 'rgba(255,255,255,0.22)' : 'transparent'}
          strokeWidth={1}
        />
      </svg>
      {known && !empty && <span className="spool-remain">{tray.remain}%</span>}
    </div>
  );
}

/**
 * Alle Fächer eines Druckers nebeneinander. `compact` lässt Typ und Farbname
 * weg — so passt der Streifen auch in die Live-Kachel auf der Startseite.
 */
export function AmsStrip({ trays, compact = false }: { trays: AmsTray[]; compact?: boolean }) {
  if (trays.length === 0) return null;

  return (
    <div className={`ams-strip${compact ? ' compact' : ''}`}>
      {trays.map((tray) => {
        const empty = tray.type === 'leer' || tray.type === '';
        return (
          <div
            className={`ams-slot${tray.active ? ' active' : ''}`}
            key={tray.id}
            title={`${empty ? 'Leer' : `${tray.type} · ${colorName(tray.color)}`}${
              tray.remain >= 0 ? ` · ${tray.remain}% übrig` : ''
            }`}
          >
            <Spool tray={tray} size={compact ? 34 : 46} />
            {!compact && (
              <div className="ams-slot-text">
                <div className="ams-slot-type">{empty ? 'leer' : tray.type}</div>
                <div className="ams-slot-color">{empty ? '–' : colorName(tray.color)}</div>
              </div>
            )}
            {tray.active && !compact && <span className="ams-active-tag">aktiv</span>}
          </div>
        );
      })}
    </div>
  );
}
