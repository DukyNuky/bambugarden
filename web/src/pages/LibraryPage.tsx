import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  IconClose,
  IconDownload,
  IconFolder,
  IconLibrary,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSlice,
  IconStar,
  IconTrash,
} from '../components/Icons';
import HelperDialog from '../components/HelperDialog';
import ShareDialog from '../components/ShareDialog';
import UploadDialog from '../components/UploadDialog';
import { api, type ModelSummary } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getOpenMode, openPrintFile, type ShareLink } from '../lib/bambu';
import { DRAG_MODEL_MIME, useCollections } from '../lib/collections';
import { relativeTime } from '../lib/format';
import { useToast } from '../lib/toast';

function ModelCard({
  model,
  canDelete,
  busy,
  activeCollectionId,
  onToggleFavorite,
  onDelete,
  onOpenInStudio,
  onRemoveFromCollection,
}: {
  model: ModelSummary;
  canDelete: boolean;
  busy: boolean;
  activeCollectionId: number | null;
  onToggleFavorite: (id: number) => void;
  onDelete: (model: ModelSummary) => void;
  onOpenInStudio: (model: ModelSummary) => void;
  onRemoveFromCollection?: (model: ModelSummary) => void;
}) {
  const navigate = useNavigate();
  const [dragging, setDragging] = useState(false);
  const downloadMode = getOpenMode() === 'download';
  const studioTitle = !downloadMode
    ? 'In Bambu Studio öffnen'
    : model.print_ready > 0
      ? 'Druckfertige Datei herunterladen'
      : 'Datei zum Slicen herunterladen';

  function handleDragStart(event: React.DragEvent) {
    const payload = JSON.stringify({
      id: model.id,
      title: model.title,
      fromCollectionId: activeCollectionId,
    });
    event.dataTransfer.setData(DRAG_MODEL_MIME, payload);
    event.dataTransfer.setData('text/plain', payload);
    event.dataTransfer.effectAllowed = 'move';
    setDragging(true);
  }

  return (
    <article
      className={`model-card${dragging ? ' dragging' : ''}`}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={() => setDragging(false)}
      onClick={() => navigate(`/model/${model.id}`)}
    >
      <div className="model-thumb">
        {model.thumb ? (
          <img src={`/api/thumbs/${model.thumb}`} alt="" loading="lazy" draggable={false} />
        ) : (
          <IconLibrary size={34} className="model-thumb-empty" />
        )}

        <div className="card-actions">
          {model.open_file_id && (
            <button
              className={`card-btn${busy ? ' on' : ''}`}
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                onOpenInStudio(model);
              }}
              aria-label={studioTitle}
              title={studioTitle}
            >
              {busy ? (
                <IconRefresh size={14} className="spin" />
              ) : downloadMode ? (
                <IconDownload size={14} />
              ) : (
                <IconSlice size={14} />
              )}
            </button>
          )}

          <button
            className={`card-btn${model.is_favorite ? ' on' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite(model.id);
            }}
            aria-label={model.is_favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
            title={model.is_favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
          >
            <IconStar size={15} filled={Boolean(model.is_favorite)} />
          </button>

          {activeCollectionId && onRemoveFromCollection && (
            <button
              className="card-btn"
              onClick={(event) => {
                event.stopPropagation();
                onRemoveFromCollection(model);
              }}
              aria-label="Aus Sammlung entfernen"
              title="Aus Sammlung entfernen"
            >
              <IconClose size={14} />
            </button>
          )}

          {canDelete && (
            <button
              className="card-btn danger"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(model);
              }}
              aria-label="Model löschen"
              title="Model löschen"
            >
              <IconTrash size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="model-body">
        <div className="model-title">{model.title}</div>

        {model.tags.length > 0 && (
          <div className="chip-row">
            {model.tags.slice(0, 3).map((tag) => (
              <span className="chip" key={tag} onClick={(e) => e.stopPropagation()}>
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="model-meta">
          <span>
            {model.file_count} Datei{model.file_count === 1 ? '' : 'en'}
          </span>
          {model.print_ready > 0 && (
            <span className="row" style={{ gap: 4, color: 'var(--accent)' }} title="Druckfertige 3MF vorhanden">
              <IconSlice size={12} />
              {model.print_ready}
            </span>
          )}
          {model.print_count > 0 && (
            <span
              className="printed-badge"
              title={`Bereits ${model.print_count}× erfolgreich gedruckt`}
            >
              ✓ {model.print_count}× gedruckt
            </span>
          )}
          <span className="spacer" />
          <span>{relativeTime(model.updated_at)}</span>
        </div>
      </div>
    </article>
  );
}

export default function LibraryPage() {
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [tags, setTags] = useState<{ name: string; count: number }[]>([]);
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sort, setSort] = useState('recent');
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [share, setShare] = useState<ShareLink | null>(null);
  const [helperPrompt, setHelperPrompt] = useState<
    { link: ShareLink; name: string; error?: string; fileId: number } | null
  >(null);
  const [busyFile, setBusyFile] = useState<number | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const toast = useToast();
  const { collections, revision, removeModel, renameCollection } = useCollections();

  const rawCol = Number(searchParams.get('sammlung') || 0);
  const activeCollectionId = Number.isInteger(rawCol) && rawCol > 0 ? rawCol : null;
  const activeCollection = activeCollectionId
    ? collections.find((c) => c.id === activeCollectionId) ?? null
    : null;

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (activeTag) params.set('tag', activeTag);
    if (activeCollectionId) params.set('collection', String(activeCollectionId));
    if (onlyFavorites) params.set('favorites', '1');
    params.set('sort', sort);

    const [modelData, tagData] = await Promise.all([
      api.get<{ models: ModelSummary[] }>(`/api/models?${params}`),
      api.get<{ tags: { name: string; count: number }[] }>('/api/tags'),
    ]);
    setModels(modelData.models);
    setTags(tagData.tags);
    setLoading(false);
  }, [search, activeTag, activeCollectionId, onlyFavorites, sort, revision]);

  // Suche entprellen, damit nicht bei jedem Tastendruck eine Anfrage rausgeht.
  useEffect(() => {
    const timer = setTimeout(() => {
      load().catch(() => setLoading(false));
    }, 220);
    return () => clearTimeout(timer);
  }, [load]);

  async function toggleFavorite(id: number) {
    const result = await api.post<{ favorite: boolean }>(`/api/models/${id}/favorite`);
    setModels((prev) =>
      prev.map((model) => (model.id === id ? { ...model, is_favorite: result.favorite ? 1 : 0 } : model)),
    );
  }

  async function remove(model: ModelSummary) {
    if (!confirm(`„${model.title}“ mit allen Dateien löschen?`)) return;
    try {
      await api.del(`/api/models/${model.id}`);
      setModels((prev) => prev.filter((m) => m.id !== model.id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function openFile(fileId: number, title: string) {
    // Der Helfer lädt die Datei erst herunter — bei großen 3MFs dauert das,
    // deshalb bekommt die Kachel solange einen Spinner.
    setBusyFile(fileId);
    try {
      // Den Dateinamen kennt die Übersicht nicht — der Helfer nimmt dann den
      // aus dem Content-Disposition des Downloads.
      const outcome = await openPrintFile(fileId);

      if (outcome.kind === 'helper') toast(`„${title}“ wird in Bambu Studio geöffnet`);
      else if (outcome.kind === 'protocol') toast(`„${title}“ wird an Bambu Studio übergeben`);
      else if (outcome.kind === 'direct') {
        toast(`„${title}“ geladen — im Browser „Ähnliche Dateien immer öffnen“ für 1-Klick-Start aktivieren`);
      }
      else if (outcome.kind === 'helper-missing') {
        setHelperPrompt({ link: outcome.link, name: title, error: outcome.error, fileId });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyFile(null);
    }
  }

  function openInStudio(model: ModelSummary) {
    if (!model.open_file_id) return;
    void openFile(model.open_file_id, model.title);
  }

  async function removeFromActiveCollection(model: ModelSummary) {
    if (!activeCollectionId) return;
    try {
      await removeModel(activeCollectionId, model.id);
      toast(`„${model.title}“ aus „${activeCollection?.name ?? 'Sammlung'}“ entfernt`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRenameCollection() {
    if (!activeCollection) return;
    const next = prompt('Neuer Name für die Sammlung:', activeCollection.name)?.trim();
    if (!next || next === activeCollection.name) return;
    try {
      await renameCollection(activeCollection.id, next);
      toast(`Sammlung in „${next}“ umbenannt`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="row" style={{ gap: 10 }}>
            {activeCollection ? (
              <>
                <span style={{ color: activeCollection.color, display: 'inline-flex' }}>
                  <IconFolder size={22} />
                </span>
                <span>{activeCollection.name}</span>
              </>
            ) : (
              'Bibliothek'
            )}
          </h1>
          <div className="page-sub">
            {models.length} Model{models.length === 1 ? '' : 'e'}
            {activeTag && ` mit Tag „${activeTag}“`}
            {activeCollection && ' · Modelle per Drag & Drop in andere Sammlungen verschieben'}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {activeCollection && (
            <button className="btn" onClick={handleRenameCollection}>
              Umbenennen
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setUploading(true)}>
            <IconPlus size={16} />
            Hinzufügen
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="row row-wrap" style={{ marginBottom: 16 }}>
        <div className="search">
          <IconSearch size={15} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nach Titel, Beschreibung oder Designer suchen …"
          />
        </div>
        <button
          className={`chip${onlyFavorites ? ' on' : ''}`}
          style={{ padding: '6px 12px' }}
          onClick={() => setOnlyFavorites((v) => !v)}
        >
          <IconStar size={12} filled={onlyFavorites} />
          Favoriten
        </button>
        <span className="spacer" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: 'auto' }}>
          <option value="recent">Zuletzt geändert</option>
          <option value="oldest">Älteste zuerst</option>
          <option value="title">Titel A–Z</option>
        </select>
      </div>

      {tags.length > 0 && (
        <div className="chip-row" style={{ marginBottom: 20 }}>
          <span className={`chip${activeTag === '' ? ' on' : ''}`} onClick={() => setActiveTag('')}>
            Alle
          </span>
          {tags.map((tag) => (
            <span
              key={tag.name}
              className={`chip${activeTag === tag.name ? ' on' : ''}`}
              onClick={() => setActiveTag(activeTag === tag.name ? '' : tag.name)}
            >
              {tag.name}
              <span className="faint">{tag.count}</span>
            </span>
          ))}
        </div>
      )}

      {loading ? (
        <div className="empty">Lade Bibliothek …</div>
      ) : models.length === 0 ? (
        <div className="empty">
          <IconLibrary size={44} className="empty-icon" />
          <div style={{ fontWeight: 600, color: 'var(--text-muted)' }}>
            {search || activeTag || onlyFavorites
              ? 'Nichts gefunden'
              : activeCollection
                ? `Sammlung „${activeCollection.name}“ ist noch leer`
                : 'Noch nichts in der Bibliothek'}
          </div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            {search || activeTag || onlyFavorites
              ? 'Filter anpassen oder Suche zurücksetzen.'
              : activeCollection
                ? 'Ziehe Modelle aus „Alle Modelle“ per Drag & Drop links auf diese Sammlung.'
                : 'Lade deine erste STL oder 3MF hoch.'}
          </div>
        </div>
      ) : (
        <div className="grid-models">
          {models.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              canDelete={user?.role === 'admin' || model.created_by === user?.id}
              busy={busyFile !== null && busyFile === model.open_file_id}
              activeCollectionId={activeCollectionId}
              onToggleFavorite={toggleFavorite}
              onDelete={remove}
              onOpenInStudio={openInStudio}
              onRemoveFromCollection={removeFromActiveCollection}
            />
          ))}
        </div>
      )}

      {share && <ShareDialog link={share} onClose={() => setShare(null)} />}

      {helperPrompt && (
        <HelperDialog
          link={helperPrompt.link}
          name={helperPrompt.name}
          error={helperPrompt.error}
          onClose={() => setHelperPrompt(null)}
          onReady={() => {
            const { fileId, name } = helperPrompt;
            setHelperPrompt(null);
            void openFile(fileId, name);
          }}
        />
      )}

      {uploading && (
        <UploadDialog
          onClose={() => setUploading(false)}
          onDone={(result) => {
            setUploading(false);
            // Bei mehreren neuen Models zurück in die Übersicht statt in eines davon.
            if (result.id) navigate(`/model/${result.id}`);
            else load();
          }}
        />
      )}
    </>
  );
}
