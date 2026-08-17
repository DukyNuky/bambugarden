import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconExternal, IconImport, IconLink, IconPlus, IconTrash, IconWish } from '../components/Icons';
import Modal from '../components/Modal';
import { api, ApiError, type WishItem } from '../lib/api';
import { useAuth } from '../lib/auth';
import { relativeTime } from '../lib/format';
import { useToast } from '../lib/toast';

const STATUS_LABELS: Record<WishItem['status'], string> = {
  open: 'Offen',
  planned: 'Eingeplant',
  printed: 'Gedruckt',
  rejected: 'Abgelehnt',
};

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Alle' },
  { value: 'open', label: 'Offen' },
  { value: 'planned', label: 'Eingeplant' },
  { value: 'printed', label: 'Gedruckt' },
  { value: 'rejected', label: 'Abgelehnt' },
];

type LinkMeta = { title?: string; image?: string; designer?: string; source: string };

function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [meta, setMeta] = useState<LinkMeta | null>(null);
  const [duplicate, setDuplicate] = useState<{ title: string } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Vorschau laden, sobald ein plausibler Link eingegeben wurde.
  useEffect(() => {
    const trimmed = url.trim();
    if (!/^https?:\/\/.+\..+/.test(trimmed)) {
      setMeta(null);
      setDuplicate(null);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ meta: LinkMeta; duplicate: { title: string } | null }>(
          `/api/wishlist/preview?url=${encodeURIComponent(trimmed)}`,
        );
        if (cancelled) return;
        setMeta(data.meta);
        setDuplicate(data.duplicate);
        setTitle((current) => current || data.meta.title || '');
      } catch {
        if (!cancelled) setMeta(null);
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setLoadingPreview(false);
    };
  }, [url]);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await api.post('/api/wishlist', { url: url.trim(), title: title.trim(), notes });
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Wunsch hinzufügen"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || !url.trim() || Boolean(duplicate)}>
            {busy ? 'Speichert …' : 'Auf die Wunschliste'}
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}

      <div className="field">
        <label htmlFor="wish-url">Link</label>
        <input
          id="wish-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://makerworld.com/de/models/…"
          autoFocus
        />
        <div className="faint" style={{ fontSize: 11.5, marginTop: 5 }}>
          {loadingPreview
            ? 'Lade Vorschau …'
            : 'Bei MakerWorld werden Titel, Bild und Designer automatisch geholt.'}
        </div>
      </div>

      {duplicate && (
        <div className="alert alert-error">
          Dieser Link steht schon auf der Wunschliste: „{duplicate.title}“
        </div>
      )}

      {meta && !duplicate && (
        <div className="row" style={{ gap: 12, marginBottom: 14 }}>
          {meta.image ? (
            <img className="wish-thumb" src={meta.image} alt="" referrerPolicy="no-referrer" />
          ) : (
            <div className="wish-thumb" style={{ display: 'grid', placeItems: 'center' }}>
              <IconLink size={18} className="faint" />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{meta.title}</div>
            {meta.designer && <div className="faint" style={{ fontSize: 12 }}>von {meta.designer}</div>}
            {meta.source === 'url' && (
              <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>
                Die Seite hat keine Vorschau herausgegeben — Titel bitte selbst setzen.
              </div>
            )}
          </div>
        </div>
      )}

      <div className="field">
        <label htmlFor="wish-title">Titel</label>
        <input
          id="wish-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Wird aus dem Link übernommen"
        />
      </div>

      <div className="field">
        <label htmlFor="wish-notes">Anmerkung (optional)</label>
        <textarea
          id="wish-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Wunschfarbe, Größe, wofür du es brauchst …"
        />
      </div>
    </Modal>
  );
}

export default function WishlistPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<WishItem[]>([]);
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState<number | null>(null);

  const load = useCallback(async () => {
    const data = await api.get<{ items: WishItem[] }>(
      `/api/wishlist${filter ? `?status=${filter}` : ''}`,
    );
    setItems(data.items);
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    load().catch(() => setLoading(false));
  }, [load]);

  async function vote(item: WishItem) {
    const result = await api.post<{ voted: boolean; votes: number }>(`/api/wishlist/${item.id}/vote`);
    setItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, voted: result.voted ? 1 : 0, votes: result.votes } : it)),
    );
  }

  /**
   * Holt den Wunsch als Model in die Bibliothek. Bei MakerWorld kommen die
   * Dateien mit, sonst bleibt es beim Steckbrief mit Quell-Link — der Server
   * sagt in `warning`, woran es lag.
   */
  async function importToLibrary(item: WishItem) {
    setImporting(item.id);
    toast(`Hole „${item.title}“ …`, 'info');

    try {
      const result = await api.post<{ modelId: number; files: number; warning?: string }>(
        `/api/wishlist/${item.id}/import`,
      );

      if (result.files > 0) {
        toast(
          `„${item.title}“ liegt jetzt mit ${result.files} ${result.files === 1 ? 'Datei' : 'Dateien'} in der Bibliothek`,
        );
      } else {
        toast(result.warning ?? `„${item.title}“ wurde ohne Dateien angelegt`, 'info');
      }
      load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) load();
      toast((err as Error).message, 'error');
    } finally {
      setImporting(null);
    }
  }

  async function setStatus(item: WishItem, status: WishItem['status']) {
    await api.patch(`/api/wishlist/${item.id}`, { status });
    load();
  }

  async function remove(item: WishItem) {
    if (!confirm(`„${item.title}“ von der Wunschliste entfernen?`)) return;
    await api.del(`/api/wishlist/${item.id}`);
    load();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Wunschliste</h1>
          <div className="page-sub">
            Links zu Modellen, die gedruckt werden sollen — sortiert nach Stimmen
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <IconPlus size={16} />
          Wunsch hinzufügen
        </button>
      </div>

      <div className="chip-row" style={{ marginBottom: 18 }}>
        {FILTERS.map((option) => (
          <span
            key={option.value}
            className={`chip${filter === option.value ? ' on' : ''}`}
            onClick={() => setFilter(option.value)}
          >
            {option.label}
          </span>
        ))}
      </div>

      {loading ? (
        <div className="empty">Lade …</div>
      ) : items.length === 0 ? (
        <div className="empty">
          <IconWish size={44} className="empty-icon" />
          <div style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Die Wunschliste ist leer</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            Füge einen MakerWorld-Link ein — Titel und Bild kommen automatisch dazu.
          </div>
        </div>
      ) : (
        <div className="stack">
          {items.map((item) => {
            const mayEdit = user?.role === 'admin' || item.created_by === user?.id;
            return (
              <article className="wish-card" key={item.id}>
                <button className={`vote-btn${item.voted ? ' on' : ''}`} onClick={() => vote(item)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m18 15-6-6-6 6" />
                  </svg>
                  <span className="vote-count">{item.votes}</span>
                </button>

                {item.image_url ? (
                  <img className="wish-thumb" src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <div className="wish-thumb" style={{ display: 'grid', placeItems: 'center' }}>
                    <IconLink size={20} className="faint" />
                  </div>
                )}

                <div className="wish-main">
                  <div className="row" style={{ gap: 8 }}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontWeight: 600, fontSize: 14 }}
                    >
                      {item.title}
                    </a>
                    <IconExternal size={12} className="faint" />
                    <span className={`status-pill status-${item.status}`}>{STATUS_LABELS[item.status]}</span>
                  </div>

                  {item.notes && <div className="muted" style={{ fontSize: 12.5 }}>{item.notes}</div>}

                  <div className="faint" style={{ fontSize: 11.5 }}>
                    von {item.created_by_name ?? 'unbekannt'} · {relativeTime(item.created_at)}
                    {item.model_title && (
                      <>
                        {' '}
                        ·{' '}
                        <Link to={`/model/${item.model_id}`} style={{ color: 'var(--accent)' }}>
                          in der Bibliothek: {item.model_title}
                        </Link>
                      </>
                    )}
                  </div>

                  <div className="row row-wrap" style={{ marginTop: 'auto', gap: 6 }}>
                    {!item.model_id && (
                      <button
                        className="btn btn-sm"
                        onClick={() => importToLibrary(item)}
                        disabled={importing !== null}
                        title="Model anlegen und die Dateien holen, soweit die Quelle sie herausgibt"
                      >
                        <IconImport size={13} />
                        {importing === item.id ? 'Holt …' : 'In die Bibliothek'}
                      </button>
                    )}
                    {user?.role === 'admin' &&
                      (['open', 'planned', 'printed', 'rejected'] as const)
                        .filter((status) => status !== item.status)
                        .map((status) => (
                          <button key={status} className="btn btn-sm btn-ghost" onClick={() => setStatus(item, status)}>
                            → {STATUS_LABELS[status]}
                          </button>
                        ))}
                    {mayEdit && (
                      <button className="btn btn-sm btn-ghost" onClick={() => remove(item)} aria-label="Entfernen">
                        <IconTrash size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {adding && (
        <AddDialog
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            load();
          }}
        />
      )}
    </>
  );
}
