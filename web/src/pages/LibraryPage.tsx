import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  IconClose,
  IconDownload,
  IconFolder,
  IconLibrary,
  IconLink,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconSearch,
  IconSlice,
  IconStar,
  IconTrash,
} from '../components/Icons';
import FilterMenu from '../components/FilterMenu';
import HelperDialog from '../components/HelperDialog';
import ShareDialog from '../components/ShareDialog';
import UploadDialog from '../components/UploadDialog';
import { api, type Collection, type ModelSummary } from '../lib/api';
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
  badge,
  onToggleFavorite,
  onDelete,
  onOpenInStudio,
  onRemoveFromCollection,
}: {
  model: ModelSummary;
  canDelete: boolean;
  busy: boolean;
  activeCollectionId: number | null;
  /** Sammlungen, in denen das Model (außer der gerade offenen) liegt — sortiert. */
  badge: Collection[];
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

        {badge.length > 0 && (
          <button
            type="button"
            className="collection-badge"
            title={`Sammlung: ${badge.map((c) => c.name).join(', ')} — öffnen`}
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/bibliothek?sammlung=${badge[0].id}`);
            }}
          >
            <span className="collection-badge-icon" style={{ color: badge[0].color }}>
              <IconFolder size={12} />
            </span>
            <span className="collection-badge-name">{badge[0].name}</span>
            {badge.length > 1 && <span className="collection-badge-more">+{badge.length - 1}</span>}
          </button>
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

const SORTS = ['recent', 'oldest', 'title', 'prints'] as const;
const IN_COLLECTIONS = ['alle', 'ohne', 'mit'] as const;
const PRINTED = ['alle', 'ja', 'nein'] as const;
const SOURCES = ['alle', 'makerworld', 'eigene'] as const;

type ClientFilters = {
  inCollections: (typeof IN_COLLECTIONS)[number];
  printed: (typeof PRINTED)[number];
  source: (typeof SOURCES)[number];
};

function readParam<T extends string>(params: URLSearchParams, key: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(key);
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Sammlung, Druckstand und Quelle filtert die Seite selbst: Die Liste ist ohnehin
 * vollständig geladen, so kosten Umschalten und die Zahlen im Menü keine Anfrage.
 */
function matches(model: ModelSummary, filters: ClientFilters): boolean {
  const inSome = (model.collection_ids ?? []).length > 0;
  if (filters.inCollections === 'ohne' && inSome) return false;
  if (filters.inCollections === 'mit' && !inSome) return false;
  if (filters.printed === 'ja' && model.print_count === 0) return false;
  if (filters.printed === 'nein' && model.print_count > 0) return false;
  if (filters.source === 'makerworld' && !model.from_makerworld) return false;
  if (filters.source === 'eigene' && model.from_makerworld) return false;
  return true;
}

export default function LibraryPage() {
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [tags, setTags] = useState<{ name: string; count: number }[]>([]);
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [share, setShare] = useState<ShareLink | null>(null);
  const [helperPrompt, setHelperPrompt] = useState<
    { link: ShareLink; name: string; error?: string; fileId: number } | null
  >(null);
  const [busyFile, setBusyFile] = useState<number | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const toast = useToast();
  const { collections, revision, removeModel, renameCollection } = useCollections();

  const rawCol = Number(searchParams.get('sammlung') || 0);
  const activeCollectionId = Number.isInteger(rawCol) && rawCol > 0 ? rawCol : null;
  const activeCollection = activeCollectionId
    ? collections.find((c) => c.id === activeCollectionId) ?? null
    : null;

  // Filter und Sortierung stehen in der Adresszeile: Zurück und Lesezeichen behalten sie.
  const activeTag = searchParams.get('tag') ?? '';
  const onlyFavorites = searchParams.get('favoriten') === '1';
  const sort = readParam(searchParams, 'sortierung', SORTS, 'recent');
  // In einer Sammlung ist „ohne Sammlung“ sinnlos — dort gilt der Filter nicht.
  const inCollections = activeCollectionId ? 'alle' : readParam(searchParams, 'sammlungen', IN_COLLECTIONS, 'alle');
  const printed = readParam(searchParams, 'gedruckt', PRINTED, 'alle');
  const source = readParam(searchParams, 'quelle', SOURCES, 'alle');

  const setParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const setActiveTag = (tag: string) => setParam('tag', tag || null);
  const setOnlyFavorites = (on: boolean) => setParam('favoriten', on ? '1' : null);
  const setSort = (value: string) => setParam('sortierung', value === 'recent' ? null : value);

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

  const filters: ClientFilters = { inCollections, printed, source };
  const shown = useMemo(() => models.filter((model) => matches(model, filters)), [models, inCollections, printed, source]);
  const countWith = (patch: Partial<ClientFilters>) =>
    models.filter((model) => matches(model, { ...filters, ...patch })).length;
  const clientFiltered = inCollections !== 'alle' || printed !== 'alle' || source !== 'alle';
  const anyFilter = clientFiltered || Boolean(search.trim() || activeTag || onlyFavorites);

  const collectionById = useMemo(() => new Map(collections.map((c) => [c.id, c])), [collections]);
  const badgeOf = (model: ModelSummary): Collection[] =>
    (model.collection_ids ?? [])
      .filter((id) => id !== activeCollectionId)
      .map((id) => collectionById.get(id))
      .filter((c): c is Collection => Boolean(c))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));

  function resetFilters() {
    setSearch('');
    setSearchParams(
      (current) => {
        const next = new URLSearchParams();
        const collection = current.get('sammlung');
        if (collection) next.set('sammlung', collection);
        const sortValue = current.get('sortierung');
        if (sortValue) next.set('sortierung', sortValue);
        return next;
      },
      { replace: true },
    );
  }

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
          <div className="page-sub row row-wrap" style={{ gap: 6 }}>
            <span>
              {clientFiltered
                ? `${shown.length} von ${models.length} Modell${models.length === 1 ? '' : 'en'}`
                : `${models.length} Model${models.length === 1 ? '' : 'e'}`}
              {activeTag && ` mit Tag „${activeTag}“`}
            </span>
            {anyFilter && (
              <>
                <span aria-hidden="true">·</span>
                <button type="button" className="link-button" onClick={resetFilters}>
                  Filter zurücksetzen
                </button>
              </>
            )}
            {inCollections === 'ohne' && (
              <>
                <span aria-hidden="true">·</span>
                <span>Zum Einsortieren ein Model links auf eine Sammlung ziehen</span>
              </>
            )}
            {activeCollection && <span>· Modelle per Drag & Drop in andere Sammlungen verschieben</span>}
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
        {!activeCollectionId && (
          <FilterMenu
            icon={<IconFolder size={14} />}
            label="Sammlung"
            value={inCollections}
            neutral="alle"
            onChange={(value) => setParam('sammlungen', value === 'alle' ? null : value)}
            options={[
              { value: 'alle', label: 'Alle Modelle', count: countWith({ inCollections: 'alle' }) },
              {
                value: 'ohne',
                label: 'Ohne Sammlung',
                hint: 'nur, was noch nicht einsortiert ist',
                count: countWith({ inCollections: 'ohne' }),
              },
              {
                value: 'mit',
                label: 'In einer Sammlung',
                hint: 'nur bereits einsortierte Modelle',
                count: countWith({ inCollections: 'mit' }),
              },
            ]}
            footer="Auf jeder Kachel zeigt ein Abzeichen oben links, in welcher Sammlung das Model liegt."
          />
        )}
        <FilterMenu
          icon={<IconPrinter size={14} />}
          label="Gedruckt"
          value={printed}
          neutral="alle"
          onChange={(value) => setParam('gedruckt', value === 'alle' ? null : value)}
          options={[
            { value: 'alle', label: 'Egal', count: countWith({ printed: 'alle' }) },
            {
              value: 'ja',
              label: 'Schon gedruckt',
              hint: 'mindestens ein fertiger Druck',
              count: countWith({ printed: 'ja' }),
            },
            {
              value: 'nein',
              label: 'Noch nie gedruckt',
              hint: 'liegt bisher nur in der Bibliothek',
              count: countWith({ printed: 'nein' }),
            },
          ]}
        />
        <FilterMenu
          icon={<IconLink size={14} />}
          label="Quelle"
          value={source}
          neutral="alle"
          onChange={(value) => setParam('quelle', value === 'alle' ? null : value)}
          options={[
            { value: 'alle', label: 'Alle Quellen', count: countWith({ source: 'alle' }) },
            {
              value: 'makerworld',
              label: 'MakerWorld',
              hint: 'Datei oder Link von MakerWorld',
              count: countWith({ source: 'makerworld' }),
            },
            {
              value: 'eigene',
              label: 'Eigene Dateien',
              hint: 'selbst konstruiert oder hochgeladen',
              count: countWith({ source: 'eigene' }),
            },
          ]}
        />
        <button
          type="button"
          className={`filter-chip filter-solo${onlyFavorites ? ' on' : ''}`}
          onClick={() => setOnlyFavorites(!onlyFavorites)}
          aria-pressed={onlyFavorites}
        >
          <IconStar size={13} filled={onlyFavorites} />
          Favoriten
        </button>
        <span className="spacer" />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          style={{ width: 'auto' }}
          aria-label="Sortierung"
        >
          <option value="recent">Zuletzt geändert</option>
          <option value="oldest">Älteste zuerst</option>
          <option value="title">Titel A–Z</option>
          <option value="prints">Am häufigsten gedruckt</option>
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
      ) : shown.length === 0 ? (
        <div className="empty">
          <IconLibrary size={44} className="empty-icon" />
          <div style={{ fontWeight: 600, color: 'var(--text-muted)' }}>
            {anyFilter
              ? 'Nichts gefunden'
              : activeCollection
                ? `Sammlung „${activeCollection.name}“ ist noch leer`
                : 'Noch nichts in der Bibliothek'}
          </div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            {anyFilter
              ? 'Filter anpassen oder zurücksetzen.'
              : activeCollection
                ? 'Ziehe Modelle aus „Alle Modelle“ per Drag & Drop links auf diese Sammlung.'
                : 'Lade deine erste STL oder 3MF hoch.'}
          </div>
        </div>
      ) : (
        <div className="grid-models">
          {shown.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              canDelete={user?.role === 'admin' || model.created_by === user?.id}
              busy={busyFile !== null && busyFile === model.open_file_id}
              activeCollectionId={activeCollectionId}
              badge={badgeOf(model)}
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
