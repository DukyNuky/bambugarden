import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconLibrary, IconPlus, IconSearch, IconSlice, IconStar } from '../components/Icons';
import UploadDialog from '../components/UploadDialog';
import { api, type ModelSummary } from '../lib/api';
import { relativeTime } from '../lib/format';

function ModelCard({ model, onToggleFavorite }: { model: ModelSummary; onToggleFavorite: (id: number) => void }) {
  const navigate = useNavigate();

  return (
    <article className="model-card" onClick={() => navigate(`/model/${model.id}`)}>
      <div className="model-thumb">
        {model.thumb ? (
          <img src={`/api/thumbs/${model.thumb}`} alt="" loading="lazy" />
        ) : (
          <IconLibrary size={34} className="model-thumb-empty" />
        )}
        <button
          className={`fav-btn${model.is_favorite ? ' on' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleFavorite(model.id);
          }}
          aria-label={model.is_favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
        >
          <IconStar size={15} filled={Boolean(model.is_favorite)} />
        </button>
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
  const navigate = useNavigate();

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (activeTag) params.set('tag', activeTag);
    if (onlyFavorites) params.set('favorites', '1');
    params.set('sort', sort);

    const [modelData, tagData] = await Promise.all([
      api.get<{ models: ModelSummary[] }>(`/api/models?${params}`),
      api.get<{ tags: { name: string; count: number }[] }>('/api/tags'),
    ]);
    setModels(modelData.models);
    setTags(tagData.tags);
    setLoading(false);
  }, [search, activeTag, onlyFavorites, sort]);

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

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Bibliothek</h1>
          <div className="page-sub">
            {models.length} Model{models.length === 1 ? '' : 'e'}
            {activeTag && ` mit Tag „${activeTag}“`}
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setUploading(true)}>
          <IconPlus size={16} />
          Hinzufügen
        </button>
      </div>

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
            {search || activeTag || onlyFavorites ? 'Nichts gefunden' : 'Noch nichts in der Bibliothek'}
          </div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            {search || activeTag || onlyFavorites
              ? 'Filter anpassen oder Suche zurücksetzen.'
              : 'Lade deine erste STL oder 3MF hoch.'}
          </div>
        </div>
      ) : (
        <div className="grid-models">
          {models.map((model) => (
            <ModelCard key={model.id} model={model} onToggleFavorite={toggleFavorite} />
          ))}
        </div>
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
