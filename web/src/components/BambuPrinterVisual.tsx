import type { PrinterStatus } from '../lib/api';

export const BAMBU_MODELS = [
  { value: 'H3C', label: 'Bambu Lab H3C' },
  { value: 'P3C', label: 'Bambu Lab P3C' },
  { value: 'H2D', label: 'Bambu Lab H2D' },
  { value: 'H2S', label: 'Bambu Lab H2S' },
  { value: 'P2S', label: 'Bambu Lab P2S' },
  { value: 'X1C', label: 'Bambu Lab X1 Carbon (X1C)' },
  { value: 'X1E', label: 'Bambu Lab X1E' },
  { value: 'P1S', label: 'Bambu Lab P1S' },
  { value: 'P1P', label: 'Bambu Lab P1P' },
  { value: 'A1', label: 'Bambu Lab A1' },
  { value: 'A1 mini', label: 'Bambu Lab A1 mini' },
] as const;

/** Erkennt gängige Bambu-Lab-Modelle anhand des Seriennummer-Präfixes. */
export function detectBambuModel(serial: string): string | null {
  const s = serial.trim().toUpperCase();
  if (s.startsWith('00M')) return 'X1C';
  if (s.startsWith('03W')) return 'X1E';
  if (s.startsWith('01P')) return 'P1P';
  if (s.startsWith('01S')) return 'P1S';
  if (s.startsWith('030')) return 'A1 mini';
  if (s.startsWith('039')) return 'A1';
  if (s.startsWith('094')) return 'H2D';
  if (s.startsWith('093')) return 'H2S';
  return null;
}

type Family = 'h-series' | 'x1' | 'p3-p2' | 'p1s' | 'p1p' | 'a1' | 'a1-mini';

function classifyModel(model: string): Family {
  const m = model.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (m.includes('a1mini') || m.includes('mini')) return 'a1-mini';
  if (m.startsWith('a1')) return 'a1';
  if (m.startsWith('h3') || m.startsWith('h2')) return 'h-series';
  if (m.startsWith('x1')) return 'x1';
  if (m.startsWith('p3') || m.startsWith('p2')) return 'p3-p2';
  if (m.startsWith('p1p')) return 'p1p';
  return 'p1s';
}

/**
 * Modellspezifische Live-SVG-Darstellung eines Bambu-Lab-Druckers:
 * reagiert auf Online-Status, aktiven Druck (Fortschritt + bewegter Druckkopf),
 * Kammerlicht, Heizbett-Wärme und echte AMS-Filamentfarben.
 */
export function BambuPrinterVisual({
  model,
  status,
  size = 112,
}: {
  model: string;
  status?: PrinterStatus | null;
  size?: number;
}) {
  const family = classifyModel(model);
  const online = Boolean(status?.online);
  const state = status?.state ?? 'UNKNOWN';
  const printing = online && state === 'RUNNING';
  const paused = online && state === 'PAUSE';
  const failed = online && state === 'FAILED';
  const lightOn = online && Boolean(status?.lightOn);
  const bedHot = online && ((status?.bedTarget ?? 0) > 0 || (status?.bedTemp ?? 0) >= 45);
  const nozzleHot = online && ((status?.nozzleTarget ?? 0) > 0 || (status?.nozzleTemp ?? 0) >= 80);
  const progress = Math.max(0, Math.min(100, status?.progress ?? 0));
  const trays = status?.ams?.slice(0, 4) ?? [];
  const hasAms = trays.length > 0;

  const statusColor = !online
    ? '#52525b'
    : failed
      ? '#ef4444'
      : paused
        ? '#f59e0b'
        : printing
          ? '#00c44b'
          : '#00ae42';

  const activeTray = trays.find((t) => t.active);
  const printColor = activeTray?.color || status?.externalSpool?.color || '#00ae42';

  // Höhe des gedruckten Objekts auf dem Bett (wächst mit progress)
  const buildHeight = printing || paused ? Math.max(4, Math.round((progress / 100) * 32)) : 0;

  // --- A1 / A1 mini (offenes helles Portal / Cantilever + optional AMS lite) ---
  if (family === 'a1' || family === 'a1-mini') {
    const isMini = family === 'a1-mini';
    return (
      <svg
        className={`bambu-visual${online ? '' : ' is-offline'}${printing ? ' is-printing' : ''}`}
        width={size}
        height={size}
        viewBox="0 0 120 120"
        aria-label={`Bambu Lab ${model}`}
      >
        {/* Optionales AMS lite rechts */}
        {hasAms && (
          <g transform="translate(88, 38)">
            <rect x="11" y="22" width="4" height="44" rx="2" fill="#3f3f46" />
            <rect x="4" y="64" width="18" height="4" rx="2" fill="#52525b" />
            {[0, 1, 2, 3].map((idx) => {
              const t = trays[idx];
              const cx = idx % 2 === 0 ? 7 : 19;
              const cy = idx < 2 ? 18 : 34;
              const empty = !t || t.type === 'leer';
              return (
                <g key={idx}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r="6"
                    fill={empty ? '#27272a' : t.color}
                    stroke={t?.active ? '#00c44b' : '#52525b'}
                    strokeWidth={t?.active ? '1.8' : '1'}
                  />
                  <circle cx={cx} cy={cy} r="2" fill="#18181b" />
                </g>
              );
            })}
          </g>
        )}

        <g transform={hasAms ? 'translate(-8, 4)' : 'translate(2, 4)'}>
          {/* Basis */}
          <rect x="18" y="92" width="76" height="12" rx="4" fill="#d4d4d8" />
          <rect x="22" y="95" width="68" height="6" rx="2" fill="#27272a" />
          {/* Display unten rechts */}
          <rect x="74" y="94" width="16" height="8" rx="1.5" fill="#18181b" stroke="#52525b" strokeWidth="0.8" />
          <circle cx="78" cy="98" r="1.5" fill={statusColor} />

          {/* Portal oder Cantilever */}
          {isMini ? (
            <>
              {/* A1 mini: markante Säule rechts + Auslegerarm */}
              <rect x="74" y="26" width="11" height="68" rx="3" fill="#e4e4e7" />
              <rect x="77" y="30" width="5" height="60" rx="1.5" fill="#a1a1aa" />
              <rect x="22" y={printing ? 52 : 44} width="58" height="7" rx="2.5" fill="#e4e4e7" />
            </>
          ) : (
            <>
              {/* A1: volles Zwei-Säulen-Portal */}
              <rect x="20" y="22" width="9" height="72" rx="3" fill="#e4e4e7" />
              <rect x="83" y="22" width="9" height="72" rx="3" fill="#e4e4e7" />
              <rect x="20" y="20" width="72" height="8" rx="3" fill="#d4d4d8" />
              <rect x="27" y={printing ? 52 : 44} width="58" height="6" rx="2" fill="#a1a1aa" />
            </>
          )}

          {/* Heizbett */}
          {bedHot && <rect x="28" y="83" width="52" height="6" rx="2" fill="#f97316" opacity="0.28" />}
          <rect x="26" y="85" width="56" height="5" rx="1.5" fill="#3f3f46" />
          <rect x="28" y="84" width="52" height="2" rx="1" fill="#71717a" />

          {/* Gedrucktes Objekt */}
          {buildHeight > 0 && (
            <rect
              x="42"
              y={84 - Math.min(buildHeight, 26)}
              width="24"
              height={Math.min(buildHeight, 26)}
              rx="2"
              fill={printColor}
              opacity="0.88"
            />
          )}

          {/* Druckkopf */}
          <g className={printing ? 'bambu-head-anim' : ''}>
            <rect x="46" y={printing ? 48 : 40} width="16" height="16" rx="3" fill="#f4f4f5" stroke="#52525b" strokeWidth="1" />
            <circle cx="54" cy={printing ? 55 : 47} r="3.2" fill="#27272a" />
            <path d={`M52 ${printing ? 64 : 56}h4l-2 4z`} fill={nozzleHot ? '#f97316' : '#a1a1aa'} />
          </g>
        </g>

        <text x="60" y="116" textAnchor="middle" fill="#a1a1aa" fontSize="8.5" fontWeight="600" letterSpacing="0.06em">
          {model.toUpperCase()}
        </text>
      </svg>
    );
  }

  // --- CoreXY-Modelle: H3C / H2D / H2S, X1C / X1E, P3C / P2S / P1S, P1P ---
  const isH = family === 'h-series';
  const isX1 = family === 'x1';
  const isP3 = family === 'p3-p2';
  const isOpenP1P = family === 'p1p';

  const bodyFill = isX1 ? '#52525b' : isH ? '#2a2d34' : '#27272a';
  const bodyStroke = isX1 ? '#a1a1aa' : isH ? '#6366f1' : isP3 ? '#52525b' : '#3f3f46';
  const frameX = isH ? 14 : 20;
  const frameW = isH ? 92 : 80;
  const amsY = 6;
  const bodyY = hasAms ? 28 : 16;
  const bodyH = hasAms ? 74 : 84;
  const winX = frameX + 8;
  const winW = frameW - 16;
  const winY = bodyY + 14;
  const winH = bodyH - 22;
  const bedY = winY + winH - 7;

  return (
    <svg
      className={`bambu-visual${online ? '' : ' is-offline'}${printing ? ' is-printing' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-label={`Bambu Lab ${model}`}
    >
      {/* AMS / AMS 2 Pro oben auf dem Drucker */}
      {hasAms && (
        <g>
          <rect
            x={frameX + 4}
            y={amsY}
            width={frameW - 8}
            height="20"
            rx="5"
            fill="#1e1e22"
            stroke="#52525b"
            strokeWidth="1.2"
          />
          <rect x={frameX + 8} y={amsY + 3} width={frameW - 16} height="13" rx="2.5" fill="#141417" />
          {trays.map((t, idx) => {
            const slotW = (frameW - 24) / 4;
            const sx = frameX + 12 + idx * slotW + 2;
            const empty = t.type === 'leer' || !t.type;
            return (
              <rect
                key={t.id}
                x={sx}
                y={amsY + 5}
                width={Math.max(8, slotW - 4)}
                height="9"
                rx="2"
                fill={empty ? '#27272a' : t.color}
                stroke={t.active ? '#00c44b' : 'rgba(255,255,255,0.16)'}
                strokeWidth={t.active ? '1.6' : '0.7'}
              />
            );
          })}
        </g>
      )}

      {/* Drucker-Gehäuse */}
      <rect
        x={frameX}
        y={bodyY}
        width={frameW}
        height={bodyH}
        rx="6"
        fill={bodyFill}
        stroke={isH ? '#52525b' : bodyStroke}
        strokeWidth="1.4"
      />

      {/* Obere Frontblende mit Display & Status-LED */}
      <rect x={frameX + 2} y={bodyY + 2} width={frameW - 4} height="10" rx="3" fill="#18181b" />
      {/* Status-LED */}
      <rect x={frameX + 7} y={bodyY + 5.5} width={isH || isP3 ? 16 : 8} height="3" rx="1.5" fill={statusColor} />
      {/* Display (X1 / P2S / P3C / H-Serie haben markantes Farb-Touchdisplay) */}
      {(isX1 || isP3 || isH) && (
        <rect
          x={frameX + frameW - 26}
          y={bodyY + 3.5}
          width="19"
          height="7"
          rx="1.5"
          fill={online ? '#1e293b' : '#27272a'}
          stroke={online ? '#38bdf8' : '#3f3f46'}
          strokeWidth="0.7"
        />
      )}

      {/* Druckraum / Glastür */}
      <rect
        x={winX}
        y={winY}
        width={winW}
        height={winH}
        rx="3.5"
        fill={lightOn ? '#262b28' : '#121215'}
        stroke={isOpenP1P ? '#52525b' : '#3f3f46'}
        strokeWidth={isOpenP1P ? '1.2' : '1'}
        strokeDasharray={isOpenP1P ? '4 2' : undefined}
      />

      {/* Kammerlicht-Kegel */}
      {lightOn && (
        <polygon
          points={`${winX + 8},${winY + 1} ${winX + winW - 8},${winY + 1} ${winX + winW - 2},${winY + winH - 2} ${winX + 2},${winY + winH - 2}`}
          fill="#fef08a"
          opacity="0.11"
        />
      )}

      {/* X-Achsen-Schiene */}
      <line x1={winX + 3} y1={winY + 11} x2={winX + winW - 3} y2={winY + 11} stroke="#52525b" strokeWidth="2" />

      {/* Heizbett */}
      {bedHot && (
        <rect x={winX + 6} y={bedY - 2} width={winW - 12} height="6" rx="2" fill="#f97316" opacity="0.3" />
      )}
      <rect x={winX + 6} y={bedY} width={winW - 12} height="4" rx="1.5" fill="#52525b" />
      <rect x={winX + 8} y={bedY - 1} width={winW - 16} height="1.8" rx="0.9" fill="#a1a1aa" />

      {/* Gedrucktes Bauteil */}
      {buildHeight > 0 && (
        <rect
          x={frameX + frameW / 2 - 11}
          y={bedY - 1 - Math.min(buildHeight, winH - 24)}
          width="22"
          height={Math.min(buildHeight, winH - 24)}
          rx="2"
          fill={printColor}
          opacity="0.9"
        />
      )}

      {/* Druckkopf (bei H2D/H3C breiter Dual-/Multi-Extruder-Kopf) */}
      <g className={printing ? 'bambu-head-anim' : ''}>
        <rect
          x={frameX + frameW / 2 - (isH ? 9 : 6.5)}
          y={winY + 6}
          width={isH ? 18 : 13}
          height="12"
          rx="2.5"
          fill="#d4d4d8"
          stroke="#27272a"
          strokeWidth="1"
        />
        {isH ? (
          <>
            <path d={`M${frameX + frameW / 2 - 5} ${winY + 18}h3l-1.5 3.5z`} fill={nozzleHot ? '#f97316' : '#a1a1aa'} />
            <path d={`M${frameX + frameW / 2 + 2} ${winY + 18}h3l-1.5 3.5z`} fill={nozzleHot ? '#f97316' : '#a1a1aa'} />
          </>
        ) : (
          <path d={`M${frameX + frameW / 2 - 2} ${winY + 18}h4l-2 3.5z`} fill={nozzleHot ? '#f97316' : '#a1a1aa'} />
        )}
      </g>

      {/* Glastür-Reflexion & Griff (nicht beim offenen P1P) */}
      {!isOpenP1P && (
        <>
          <line
            x1={winX + 5}
            y1={winY + winH - 6}
            x2={winX + 16}
            y2={winY + 6}
            stroke="#ffffff"
            strokeWidth="1.4"
            opacity="0.08"
            strokeLinecap="round"
          />
          <rect x={winX + winW - 4.5} y={winY + winH / 2 - 6} width="2" height="12" rx="1" fill="#71717a" />
        </>
      )}

      {/* Füße */}
      <rect x={frameX + 6} y={bodyY + bodyH} width="10" height="3" rx="1" fill="#3f3f46" />
      <rect x={frameX + frameW - 16} y={bodyY + bodyH} width="10" height="3" rx="1" fill="#3f3f46" />

      <text x="60" y="116" textAnchor="middle" fill="#a1a1aa" fontSize="8.5" fontWeight="600" letterSpacing="0.06em">
        {model.toUpperCase()}
      </text>
    </svg>
  );
}
