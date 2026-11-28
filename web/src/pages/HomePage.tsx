import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AmsStrip } from '../components/Ams';
import { BambuPrinterVisual } from '../components/BambuPrinterVisual';
import FactTile from '../components/FactTile';
import {
  IconClock,
  IconFile,
  IconLayers,
  IconLibrary,
  IconPrinter,
  IconSpool,
  IconTrophy,
  IconWish,
} from '../components/Icons';
import ProgressRing from '../components/ProgressRing';
import QuickWish from '../components/QuickWish';
import { api, type ModelSummary, type Printer, type PrinterStatus, type Stats, type WishItem } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  filamentMeters,
  formatBytes,
  formatDuration,
  formatEta,
  formatMinutes,
  formatNumber,
  relativeTime,
  stateClass,
  stateLabel,
} from '../lib/format';
import { useLive } from '../lib/live';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Noch wach';
  if (hour < 11) return 'Guten Morgen';
  if (hour < 18) return 'Hallo';
  return 'Guten Abend';
}

/** Kompakte Live-Kachel: Ring, Auftrag und die Farben, die gerade im AMS stecken. */
function LiveTile({ printer, status }: { printer: Printer; status?: PrinterStatus }) {
  const state = status?.state ?? 'UNKNOWN';
  const online = status?.online ?? false;
  const running = state === 'RUNNING' || state === 'PAUSE';
  const tone = state === 'PAUSE' ? 'warn' : state === 'FAILED' ? 'danger' : online ? 'accent' : 'muted';

  return (
    <Link to="/drucker" className={`live-tile${running ? ' running' : ''}`}>
      <ProgressRing
        value={running ? (status?.progress ?? 0) : online ? 100 : 0}
        size={92}
        stroke={8}
        tone={tone}
        label={
          running ? (
            <>
              {status?.progress ?? 0}
              <span className="progress-ring-unit">%</span>
            </>
          ) : (
            <BambuPrinterVisual model={printer.model} status={status} size={54} />
          )
        }
      />

      <div className="live-tile-main">
        <div className="row" style={{ gap: 8 }}>
          <span className={`status-dot ${online ? stateClass(state) : ''}`} />
          <strong style={{ fontSize: 14 }}>{printer.name}</strong>
          <span className="faint" style={{ fontSize: 11.5 }}>
            {online ? stateLabel(state) : 'Offline'}
          </span>
        </div>

        {running ? (
          <>
            <div className="live-tile-task">{status?.taskName || status?.gcodeFile || 'Unbenannter Druck'}</div>
            <div className="faint" style={{ fontSize: 11.5 }}>
              noch {formatMinutes(status?.remainingMinutes ?? 0)} · fertig gegen {formatEta(status?.remainingMinutes ?? 0)}
            </div>
          </>
        ) : (
          <div className="muted" style={{ fontSize: 12.5 }}>
            {online ? 'Bereit für den nächsten Auftrag' : 'Keine Verbindung'}
          </div>
        )}

        {status && status.ams.length > 0 && (
          <div className="live-tile-ams">
            <AmsStrip trays={status.ams} compact />
          </div>
        )}
      </div>
    </Link>
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const { printers, statuses } = useLive();
  const [stats, setStats] = useState<Stats | null>(null);
  const [wishes, setWishes] = useState<WishItem[]>([]);
  const [models, setModels] = useState<ModelSummary[]>([]);

  const loadWishes = useCallback(() => {
    api
      .get<{ items: WishItem[] }>('/api/wishlist?status=open')
      .then((data) => setWishes(data.items))
      .catch(() => undefined);
  }, []);

  const loadStats = useCallback(() => {
    api.get<Stats>('/api/stats').then(setStats).catch(() => undefined);
  }, []);

  useEffect(() => {
    loadStats();
    loadWishes();
    api
      .get<{ models: ModelSummary[] }>('/api/models')
      .then((data) => setModels(data.models.slice(0, 10)))
      .catch(() => undefined);
  }, [loadStats, loadWishes]);

  async function vote(item: WishItem) {
    const result = await api.post<{ voted: boolean; votes: number }>(`/api/wishlist/${item.id}/vote`);
    setWishes((prev) =>
      prev
        .map((it) => (it.id === item.id ? { ...it, voted: result.voted ? 1 : 0, votes: result.votes } : it))
        .sort((a, b) => b.votes - a.votes),
    );
  }

  const totals = stats?.totals;
  const attempts = (totals?.prints_finished ?? 0) + (totals?.prints_failed ?? 0);
  const successRate = attempts > 0 ? Math.round(((totals?.prints_finished ?? 0) / attempts) * 100) : null;
  const meters = filamentMeters(totals?.filament_grams ?? 0);
  const stackMeters = ((totals?.layers ?? 0) * 0.2) / 1000;
  const runningNow = printers.filter((p) => statuses[p.id]?.state === 'RUNNING').length;

  return (
    <>
      <section className="home-hero">
        <div className="home-hero-glow" aria-hidden="true" />

        <div className="home-hero-main">
          <div className="home-greeting">
            <h1>
              {greeting()}, {user?.display_name?.split(' ')[0]}
            </h1>
            <div className="page-sub">
              {runningNow > 0
                ? `${runningNow === 1 ? 'Ein Drucker läuft' : `${runningNow} Drucker laufen`} gerade.`
                : 'Der Drucker wartet auf Arbeit.'}{' '}
              {wishes.length > 0
                ? `${wishes.length} ${wishes.length === 1 ? 'Wunsch steht' : 'Wünsche stehen'} an.`
                : 'Die Wunschliste ist abgearbeitet.'}
            </div>
          </div>

          <QuickWish
            onAdded={() => {
              loadWishes();
              loadStats();
            }}
          />
        </div>

        <aside className="home-hero-side">
          {printers.length === 0 ? (
            <div className="live-tile empty-tile">
              <IconPrinter size={30} className="faint" />
              <div>
                <div style={{ fontWeight: 600 }}>Kein Drucker verbunden</div>
                <div className="faint" style={{ fontSize: 12 }}>
                  Ein Admin richtet ihn unter „Drucker“ ein.
                </div>
              </div>
            </div>
          ) : (
            printers.map((printer) => (
              <LiveTile key={printer.id} printer={printer} status={statuses[printer.id]} />
            ))
          )}
        </aside>
      </section>

      <section className="home-section">
        <div className="home-section-head">
          <h2>Der Drucker in Zahlen</h2>
          <div className="faint" style={{ fontSize: 12 }}>
            {totals?.first_print_at
              ? `aufgezeichnet seit ${relativeTime(totals.first_print_at)}`
              : 'sobald der erste Auftrag läuft, füllt sich das hier'}
            {totals?.longest_print_s ? ` · längster Druck ${formatDuration(totals.longest_print_s)}` : ''}
          </div>
        </div>

        <div className="fact-grid">
          <FactTile
            icon={<IconClock size={16} />}
            label="Druckzeit gesamt"
            value={(totals?.print_seconds ?? 0) / 3600}
            format={(v) => formatNumber(v, v < 100 ? 1 : 0)}
            unit="h"
            hint={`${formatNumber((totals?.print_seconds ?? 0) / 86400, 1)} Tage am Stück`}
          />
          <FactTile
            icon={<IconSpool size={16} />}
            label="Filament verdruckt"
            value={(totals?.filament_grams ?? 0) / 1000}
            format={(v) => formatNumber(v, 2)}
            unit="kg"
            tone="violet"
            hint={
              meters >= 1000
                ? `${formatNumber(meters / 1000, 2)} km Faden`
                : `${formatNumber(meters, 0)} m Faden`
            }
          />
          <FactTile
            icon={<IconLayers size={16} />}
            label="Schichten gestapelt"
            value={totals?.layers ?? 0}
            tone="info"
            hint={`${formatNumber(stackMeters, stackMeters < 10 ? 2 : 1)} m hoch bei 0,2 mm`}
          />
          <FactTile
            icon={<IconTrophy size={16} />}
            label="Erfolgreiche Drucke"
            value={totals?.prints_finished ?? 0}
            hint={successRate !== null ? `${successRate} % Erfolgsquote bei ${attempts} Aufträgen` : 'noch keine Daten'}
          />
          <FactTile
            icon={<IconLibrary size={16} />}
            label="Models in der Bibliothek"
            value={totals?.models ?? 0}
            tone="info"
            hint={`${totals?.files ?? 0} Dateien · ${formatBytes(totals?.bytes ?? 0)}`}
          />
          <FactTile
            icon={<IconWish size={16} />}
            label="Offene Wünsche"
            value={totals?.wishes_open ?? 0}
            tone="warn"
            hint={`${totals?.wishes_total ?? 0} insgesamt eingeworfen`}
          />
        </div>
      </section>

      <div className="grid-panels">
        <section className="panel">
          <div className="panel-title">
            <div>
              <h2>Anstehende Wünsche</h2>
              <div className="faint" style={{ fontSize: 11.5 }}>
                offen, nach Stimmen sortiert
              </div>
            </div>
            <Link to="/wunschliste" className="btn btn-sm btn-ghost">
              Alle ansehen
            </Link>
          </div>

          {wishes.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              <IconWish size={34} className="empty-icon" />
              <div>Nichts offen — alles gedruckt oder eingeplant.</div>
            </div>
          ) : (
            <ol className="queue">
              {wishes.slice(0, 6).map((item, index) => (
                <li className="queue-row" key={item.id}>
                  <span className={`queue-rank${index === 0 ? ' top' : ''}`}>{index + 1}</span>

                  {item.image_url ? (
                    <img className="queue-thumb" src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="queue-thumb" />
                  )}

                  <div style={{ minWidth: 0, flex: 1 }}>
                    <a href={item.url} target="_blank" rel="noreferrer" className="queue-title">
                      {item.title}
                    </a>
                    <div className="faint" style={{ fontSize: 11.5 }}>
                      von {item.created_by_name ?? 'unbekannt'} · {relativeTime(item.created_at)}
                    </div>
                  </div>

                  <button
                    className={`vote-pill${item.voted ? ' on' : ''}`}
                    onClick={() => vote(item)}
                    title={item.voted ? 'Stimme zurückziehen' : 'Dafür stimmen'}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m18 15-6-6-6 6" />
                    </svg>
                    {item.votes}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="panel">
          <div className="panel-title">
            <div>
              <h2>Neu in der Bibliothek</h2>
              <div className="faint" style={{ fontSize: 11.5 }}>
                zuletzt hochgeladen
              </div>
            </div>
            <Link to="/bibliothek" className="btn btn-sm btn-ghost">
              Zur Bibliothek
            </Link>
          </div>

          {models.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              <IconFile size={34} className="empty-icon" />
              <div>Noch nichts hochgeladen.</div>
            </div>
          ) : (
            <div className="mini-rail">
              {models.map((model) => (
                <Link to={`/model/${model.id}`} className="mini-card" key={model.id}>
                  <div className="mini-thumb">
                    {model.thumb ? (
                      <img src={`/api/thumbs/${model.thumb}`} alt="" loading="lazy" />
                    ) : (
                      <IconFile size={20} className="faint" />
                    )}
                  </div>
                  <div className="mini-title">{model.title}</div>
                  <div className="faint" style={{ fontSize: 10.5 }}>
                    {relativeTime(model.created_at)}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
