import { useEffect, useRef, useState } from 'react';
import { IconChevronDown, IconCompass, IconExternal } from './Icons';

/**
 * Sprungbrett zu den Seiten, auf denen die Modelle herkommen. Sitzt in der
 * Kopfleiste, weil dort ohnehin nichts stand — und weil der Weg meistens
 * genau so läuft: erst dort stöbern, dann den Link hier einwerfen.
 */

type Source = {
  name: string;
  url: string;
  /** Monogramm statt Logo — spart externe Bilder und lädt sofort. */
  mark: string;
  color: string;
  hint: string;
};

const PORTALS: Source[] = [
  {
    name: 'MakerWorld',
    url: 'https://makerworld.com/de',
    mark: 'MW',
    color: '#00ae42',
    hint: 'Bambu-eigen, Profile druckfertig fürs AMS',
  },
  {
    name: 'Printables',
    url: 'https://www.printables.com/de',
    mark: 'PR',
    color: '#fa6831',
    hint: 'Prusa-Community, riesig und kostenlos',
  },
  {
    name: 'Thingiverse',
    url: 'https://www.thingiverse.com',
    mark: 'TV',
    color: '#248bfb',
    hint: 'Das Archiv der frühen Jahre — viel Nützliches',
  },
  {
    name: 'Cults3D',
    url: 'https://cults3d.com/de',
    mark: 'CU',
    color: '#ff4f6e',
    hint: 'Kuratiert, viele Designer verkaufen hier',
  },
  {
    name: 'MyMiniFactory',
    url: 'https://www.myminifactory.com',
    mark: 'MM',
    color: '#f04d21',
    hint: 'Geprüfte Dateien, stark bei Tabletop und Figuren',
  },
  {
    name: 'Fab365',
    url: 'https://fab365.net',
    mark: 'F3',
    color: '#ff8a00',
    hint: 'Faltbare und trickreiche Designs, meist bezahlt',
  },
];

const SEARCH: Source[] = [
  {
    name: 'Yeggi',
    url: 'https://www.yeggi.com',
    mark: 'YE',
    color: '#ffb400',
    hint: 'Suchmaschine quer über alle Portale',
  },
  {
    name: 'STLFinder',
    url: 'https://www.stlfinder.com',
    mark: 'SF',
    color: '#7c8cff',
    hint: 'Findet auch, was in alten Ecken liegt',
  },
  {
    name: 'Thangs',
    url: 'https://thangs.com',
    mark: 'TG',
    color: '#3d5afe',
    hint: 'Sucht nach Geometrie statt nach Wörtern',
  },
  {
    name: 'Printables Suche',
    url: 'https://www.printables.com/de/search/models',
    mark: 'PS',
    color: '#fa6831',
    hint: 'Direkt in die Modellsuche von Printables',
  },
];

/** Die ersten Portale liegen offen in der Leiste, sofern Platz ist. */
const INLINE = PORTALS.slice(0, 4);

function SourceMark({ source }: { source: Source }) {
  return (
    <span className="source-mark" style={{ background: source.color }}>
      {source.mark}
    </span>
  );
}

function SourceRow({ source, onNavigate }: { source: Source; onNavigate: () => void }) {
  return (
    <a
      className="source-row"
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      onClick={onNavigate}
    >
      <SourceMark source={source} />
      <span className="source-row-main">
        <span className="source-row-name">
          {source.name}
          <IconExternal size={11} className="faint" />
        </span>
        <span className="source-row-hint">{source.hint}</span>
      </span>
    </a>
  );
}

export default function SourceLinks() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  // Außerhalb tippen oder Escape schließt — auf dem Telefon deckt die Liste
  // sonst den halben Bildschirm ab.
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

  return (
    <div className="sources" ref={wrap}>
      {INLINE.map((source) => (
        <a
          key={source.name}
          className="source-pill"
          href={source.url}
          target="_blank"
          rel="noreferrer noopener"
          title={source.hint}
        >
          <SourceMark source={source} />
          <span>{source.name}</span>
        </a>
      ))}

      <button
        className={`btn btn-sm btn-ghost sources-toggle${open ? ' on' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <IconCompass size={16} />
        <span className="sources-toggle-label">Modelle finden</span>
        <IconChevronDown size={13} className="faint" />
      </button>

      {open && (
        <div className="sources-panel" aria-label="Quellen für 3D-Modelle">
          <div className="sources-group">Portale</div>
          {PORTALS.map((source) => (
            <SourceRow key={source.name} source={source} onNavigate={() => setOpen(false)} />
          ))}

          <div className="sources-group">Suchen &amp; stöbern</div>
          {SEARCH.map((source) => (
            <SourceRow key={source.name} source={source} onNavigate={() => setOpen(false)} />
          ))}

          <div className="sources-foot">
            Link gefunden? Auf der Startseite in die Wunschbox werfen — Titel und Bild kommen
            von selbst dazu.
          </div>
        </div>
      )}
    </div>
  );
}
