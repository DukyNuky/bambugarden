import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Modal from '../components/Modal';
import { api } from './api';

export type ChangeKind = 'neu' | 'geaendert' | 'behoben';

export type Release = {
  version: string;
  date: string;
  title: string;
  groups: { kind: ChangeKind; items: { title: string; text: string }[] }[];
};

type ChangelogData = {
  current: string;
  seen: string | null;
  releases: Release[];
  /** Versionen, die dieser Benutzer noch nicht gesehen hat. */
  unseen: string[];
};

// Ohne Emoji: Nicht jedes System hat die Schrift dafür, die Farbe trägt die Gruppe.
const GROUP_LABELS: Record<ChangeKind, string> = {
  neu: 'Neu',
  geaendert: 'Geändert',
  behoben: 'Behoben',
};

type ChangelogContextValue = { open: () => void };

const ChangelogContext = createContext<ChangelogContextValue | null>(null);

/** Knopf „Neuigkeiten“ — außerhalb des angemeldeten Bereichs (Login) gibt es ihn nicht. */
export function useChangelog(): ChangelogContextValue | null {
  return useContext(ChangelogContext);
}

function ReleaseBlock({ release, current }: { release: Release; current: string }) {
  return (
    <section className="release">
      <div className="release-head">
        <span className="release-version">v{release.version}</span>
        <span className="faint">{release.date}</span>
        {release.version === current && <span className="release-current">installiert</span>}
      </div>
      <h3 className="release-title">{release.title}</h3>
      {release.groups.map((group) => (
        <div className="release-group" key={group.kind}>
          <div className={`release-group-label ${group.kind}`}>{GROUP_LABELS[group.kind]}</div>
          {group.items.map((item) => (
            <div className="release-item" key={item.title}>
              <div className="release-item-title">{item.title}</div>
              {item.text && <div className="release-item-text">{item.text}</div>}
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

/**
 * Zeigt nach einem Update beim ersten Aufruf automatisch, was neu ist, und
 * stellt `open()` für den Knopf neben der Versionsanzeige bereit.
 */
export function ChangelogProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<ChangelogData | null>(null);
  const [mode, setMode] = useState<'closed' | 'unseen' | 'all'>('closed');

  useEffect(() => {
    api
      .get<ChangelogData>('/api/changelog')
      .then((result) => {
        setData(result);
        if (result.unseen.length > 0) setMode('unseen');
      })
      .catch(() => undefined);
  }, []);

  const close = useCallback(() => {
    setMode('closed');
    if (data && data.seen !== data.current) {
      setData({ ...data, seen: data.current, unseen: [] });
      api.post('/api/changelog/seen').catch(() => undefined);
    }
  }, [data]);

  const open = useCallback(() => setMode('all'), []);

  const shown =
    data && mode === 'unseen'
      ? data.releases.filter((release) => data.unseen.includes(release.version))
      : data?.releases ?? [];

  const title =
    mode === 'unseen' && data
      ? shown.length === 1
        ? `Neu in BambuGarden ${data.current}`
        : 'Neu seit deinem letzten Besuch'
      : 'Neuigkeiten';

  return (
    <ChangelogContext.Provider value={{ open }}>
      {children}
      {mode !== 'closed' && data && (
        <Modal
          title={title}
          onClose={close}
          wide
          footer={
            mode === 'unseen' ? (
              <>
                <button className="btn btn-ghost" onClick={() => setMode('all')}>
                  Alle Versionen
                </button>
                <button className="btn btn-primary" onClick={close}>
                  Alles klar
                </button>
              </>
            ) : (
              <button className="btn" onClick={close}>
                Schließen
              </button>
            )
          }
        >
          {shown.length === 0 ? (
            <div className="faint">Für diese Version gibt es noch keine Einträge.</div>
          ) : (
            <div className="release-list">
              {shown.map((release) => (
                <ReleaseBlock key={release.version} release={release} current={data.current} />
              ))}
            </div>
          )}
        </Modal>
      )}
    </ChangelogContext.Provider>
  );
}
