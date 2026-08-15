import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BarChart, { ChartLegend, type Series } from '../components/BarChart';
import { IconStats } from '../components/Icons';
import { api, type Stats } from '../lib/api';
import { formatBytes, formatDuration, formatMonth } from '../lib/format';

/**
 * Grün/Violett statt Grün/Rot: das klassische Erfolg/Fehler-Paar ist bei
 * Rot-Grün-Sehschwäche praktisch nicht unterscheidbar (ΔE 1.6 bei Deuteranopie).
 * Dieses Paar liegt bei ΔE 24.5 und bleibt für alle lesbar.
 */
const PRINT_SERIES: Series[] = [
  { key: 'finished', label: 'Erfolgreich', color: '#00ae42' },
  { key: 'failed', label: 'Fehlgeschlagen', color: '#8b7be8' },
];

function HeroStat({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value: string | number;
  unit?: string;
  hint?: string;
}) {
  return (
    <div className="panel" style={{ padding: '16px 18px' }}>
      <div className="stat-label">{label}</div>
      <div style={{ fontSize: 28, fontWeight: 680, letterSpacing: '-0.03em', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
        {value}
        {unit && <span className="stat-unit" style={{ fontSize: 15 }}>{unit}</span>}
      </div>
      {hint && <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

export default function StatsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    api.get<Stats>('/api/stats').then(setStats).catch(() => undefined);
  }, []);

  if (!stats) return <div className="empty">Lade Statistik …</div>;

  const { totals, byMonth, topModels, byPrinter, topTags } = stats;
  const attempts = totals.prints_finished + totals.prints_failed;
  const successRate = attempts > 0 ? Math.round((totals.prints_finished / attempts) * 100) : null;

  const chartData = byMonth.map((month) => ({
    label: formatMonth(month.month),
    values: { finished: month.finished, failed: month.failed },
  }));

  const maxModelPrints = Math.max(...topModels.map((m) => m.prints), 1);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Statistik</h1>
          <div className="page-sub">Was die Bibliothek enthält und was der Drucker daraus gemacht hat</div>
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', marginBottom: 20 }}>
        <HeroStat label="Druckzeit gesamt" value={Math.round(totals.print_seconds / 3600)} unit="h" hint={formatDuration(totals.print_seconds)} />
        <HeroStat
          label="Erfolgreiche Drucke"
          value={totals.prints_finished}
          hint={successRate !== null ? `${successRate}% Erfolgsquote` : 'noch keine Daten'}
        />
        <HeroStat label="Filament" value={totals.filament_grams >= 1000 ? (totals.filament_grams / 1000).toFixed(1) : totals.filament_grams} unit={totals.filament_grams >= 1000 ? 'kg' : 'g'} hint="aus den Slicer-Daten" />
        <HeroStat label="Models" value={totals.models} hint={`${totals.files} Dateien · ${formatBytes(totals.bytes)}`} />
        <HeroStat label="Offene Wünsche" value={totals.wishes_open} />
      </div>

      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-title">
          <div>
            <h2>Drucke pro Monat</h2>
            <div className="faint" style={{ fontSize: 11.5 }}>letzte 12 Monate</div>
          </div>
          <div className="row" style={{ gap: 14 }}>
            <ChartLegend series={PRINT_SERIES} />
            <button className="btn btn-sm btn-ghost" onClick={() => setShowTable((v) => !v)}>
              {showTable ? 'Diagramm' : 'Als Tabelle'}
            </button>
          </div>
        </div>

        {byMonth.length === 0 ? (
          <div className="empty" style={{ padding: 32 }}>
            <IconStats size={36} className="empty-icon" />
            <div>Noch keine Drucke aufgezeichnet.</div>
            <div style={{ fontSize: 12.5, marginTop: 4 }}>
              Sobald ein verbundener Drucker läuft, wird jeder Auftrag hier erfasst.
            </div>
          </div>
        ) : showTable ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Monat</th>
                  <th>Erfolgreich</th>
                  <th>Fehlgeschlagen</th>
                  <th>Druckzeit</th>
                </tr>
              </thead>
              <tbody>
                {byMonth.map((month) => (
                  <tr key={month.month}>
                    <td>{formatMonth(month.month)}</td>
                    <td>{month.finished}</td>
                    <td>{month.failed}</td>
                    <td className="muted">{formatDuration(month.seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <BarChart data={chartData} series={PRINT_SERIES} height={220} />
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
        <div className="panel">
          <div className="panel-title">
            <h2>Meistgedruckte Models</h2>
          </div>
          {topModels.length === 0 ? (
            <div className="faint">Noch keine Zuordnung zwischen Druckaufträgen und Bibliothek.</div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {topModels.map((model) => (
                <Link to={`/model/${model.id}`} key={model.id} className="row" style={{ gap: 11 }}>
                  {model.thumb ? (
                    <img
                      src={`/api/thumbs/${model.thumb}`}
                      alt=""
                      style={{ width: 34, height: 26, objectFit: 'cover', borderRadius: 4, background: 'var(--panel)' }}
                    />
                  ) : (
                    <div style={{ width: 34, height: 26, borderRadius: 4, background: 'var(--panel)' }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {model.title}
                    </div>
                    <div style={{ height: 4, background: 'var(--panel)', borderRadius: 2, marginTop: 4 }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${(model.prints / maxModelPrints) * 100}%`,
                          background: 'var(--accent)',
                          borderRadius: 2,
                        }}
                      />
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {model.prints}×
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-title">
            <h2>Pro Drucker</h2>
          </div>
          {byPrinter.length === 0 ? (
            <div className="faint">Noch kein Drucker eingerichtet.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Drucker</th>
                    <th>Aufträge</th>
                    <th>Erfolgsquote</th>
                    <th>Laufzeit</th>
                  </tr>
                </thead>
                <tbody>
                  {byPrinter.map((printer) => {
                    const done = printer.finished + printer.failed;
                    return (
                      <tr key={printer.id}>
                        <td>{printer.name}</td>
                        <td>{printer.total}</td>
                        <td className="muted">{done ? `${Math.round((printer.finished / done) * 100)}%` : '–'}</td>
                        <td className="muted">{formatDuration(printer.seconds)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {topTags.length > 0 && (
          <div className="panel">
            <div className="panel-title">
              <h2>Häufigste Tags</h2>
            </div>
            <div className="chip-row">
              {topTags.map((tag) => (
                <span className="chip" key={tag.name}>
                  {tag.name}
                  <span className="faint">{tag.count}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
