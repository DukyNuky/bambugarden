import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  IconArrowLeft,
  IconClock,
  IconDownload,
  IconExternal,
  IconFile,
  IconLibrary,
  IconPlus,
  IconRefresh,
  IconSlice,
  IconStar,
  IconTrash,
} from '../components/Icons';
import HelperDialog from '../components/HelperDialog';
import Modal from '../components/Modal';
import ShareDialog from '../components/ShareDialog';
import { api, type ModelSummary, type PrintRecord, type StoredFile } from '../lib/api';
import { getOpenMode, openPrintFile, type ShareLink } from '../lib/bambu';
import { formatBytes, formatDate, formatDuration, formatDateTime } from '../lib/format';
import { useToast } from '../lib/toast';

// three.js macht den Großteil des Bundles aus und wird nur hier gebraucht.
const ModelViewer = lazy(() => import('../components/ModelViewer'));

/** Dateitypen, aus denen sich Geometrie für die 3D-Ansicht gewinnen lässt. */
const VIEWABLE = new Set(['stl', '3mf']);

/** Was Bambu Studio öffnen kann — STLs landen dort zum Slicen. */
const OPENABLE = new Set(['stl', '3mf', 'gcode']);

type Detail = {
  model: ModelSummary & { notes: string };
  files: StoredFile[];
  prints: PrintRecord[];
};

function kindBadge(kind: StoredFile['kind']) {
  const map: Record<string, string> = { '3mf': 'badge-3mf', stl: 'badge-stl', gcode: 'badge-gcode' };
  return <span className={`badge ${map[kind] ?? 'badge-other'}`}>{kind}</span>;
}

/** Kurzfassung der Slicer-Metadaten einer 3MF für die Dateizeile. */
function fileFacts(file: StoredFile): string[] {
  const facts: string[] = [formatBytes(file.size)];
  const meta = file.meta ?? {};

  // Unterscheidet die Varianten eines MakerWorld-Designs voneinander.
  if (meta.makerworld?.profileTitle) facts.push(`Profil „${meta.makerworld.profileTitle}“`);
  if (meta.totalPrediction) facts.push(`≈ ${formatDuration(meta.totalPrediction)}`);
  if (meta.totalWeight) facts.push(`${meta.totalWeight} g`);
  if (meta.filamentTypes?.length) facts.push(meta.filamentTypes.join(' + '));
  if (meta.layerHeight) facts.push(`${meta.layerHeight} mm Schicht`);
  if (meta.triangles) facts.push(`${meta.triangles.toLocaleString('de-DE')} Dreiecke`);
  if (meta.bbox) facts.push(`${meta.bbox.x} × ${meta.bbox.y} × ${meta.bbox.z} mm`);

  return facts;
}

export default function ModelPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<StoredFile | null>(null);
  // Dateien, für die der Server keine Geometrie liefern konnte — dann wird das
  // eingebettete Vorschaubild gezeigt statt einer leeren Szene.
  const [noGeometry, setNoGeometry] = useState<Set<number>>(new Set());
  const [share, setShare] = useState<ShareLink | null>(null);
  const [helperPrompt, setHelperPrompt] = useState<
    { link: ShareLink; file: StoredFile; error?: string } | null
  >(null);
  const [editing, setEditing] = useState(false);
  const [busyFile, setBusyFile] = useState<number | null>(null);
  const addFilesRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const data = await api.get<Detail>(`/api/models/${id}`);
      setDetail(data);
      // STL zuerst, sonst die erste 3MF — Hauptsache, es gibt etwas zu drehen.
      setPreview(
        (current) =>
          current ??
          data.files.find((f) => f.kind === 'stl') ??
          data.files.find((f) => f.kind === '3mf') ??
          null,
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleOpen(file: StoredFile) {
    setBusyFile(file.id);
    try {
      const outcome = await openPrintFile(file.id, file.orig_name);

      if (outcome.kind === 'helper') toast(`„${file.orig_name}“ wird in Bambu Studio geöffnet`);
      else if (outcome.kind === 'protocol') toast(`„${file.orig_name}“ wird an Bambu Studio übergeben`);
      else if (outcome.kind === 'direct') {
        toast(`„${file.orig_name}“ geladen — im Browser „Ähnliche Dateien immer öffnen“ für 1-Klick-Start aktivieren`);
      }
      else if (outcome.kind === 'helper-missing') {
        setHelperPrompt({ link: outcome.link, file, error: outcome.error });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyFile(null);
    }
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length || !detail) return;
    const form = new FormData();
    for (const file of Array.from(list)) form.append('files', file, file.name);
    await api.upload(`/api/models/${detail.model.id}/files`, form);
    await load();
  }

  async function removeFile(file: StoredFile) {
    if (!confirm(`„${file.orig_name}“ wirklich löschen?`)) return;
    await api.del(`/api/files/${file.id}`);
    setPreview((current) => (current?.id === file.id ? null : current));
    await load();
  }

  async function removeModel() {
    if (!detail) return;
    if (!confirm(`„${detail.model.title}“ mit allen Dateien löschen?`)) return;
    await api.del(`/api/models/${detail.model.id}`);
    navigate('/bibliothek');
  }

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!detail) return <div className="empty">Lade …</div>;

  const { model, files, prints } = detail;
  const printReady = files.filter((f) => f.kind === '3mf' || f.kind === 'gcode');
  // Druckfertiges zuerst, danach die rohen STLs zum Slicen.
  const openable = files
    .filter((f) => OPENABLE.has(f.kind))
    .sort((a, b) => (a.kind === 'stl' ? 1 : 0) - (b.kind === 'stl' ? 1 : 0));
  const viewableFiles = files.filter((f) => VIEWABLE.has(f.kind));
  const openMode = getOpenMode();
  const downloadMode = openMode === 'download';
  const showViewer = Boolean(preview && VIEWABLE.has(preview.kind) && !noGeometry.has(preview.id));
  // Zur gewählten Datei gehörendes Bild bevorzugen, sonst das des Models.
  const previewImage = preview?.thumb ?? model.thumb;

  return (
    <>
      <div className="row" style={{ marginBottom: 16 }}>
        <Link to="/bibliothek" className="btn btn-ghost btn-sm">
          <IconArrowLeft size={15} />
          Bibliothek
        </Link>
      </div>

      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <h1>{model.title}</h1>
          <div className="page-sub row row-wrap" style={{ gap: 12 }}>
            <span>Angelegt {formatDate(model.created_at)}</span>
            {model.created_by_name && <span>von {model.created_by_name}</span>}
            {model.designer && <span>Design: {model.designer}</span>}
            {model.source_url && (
              <a href={model.source_url} target="_blank" rel="noreferrer" className="row" style={{ gap: 4, color: 'var(--accent)' }}>
                <IconExternal size={12} />
                Quelle
              </a>
            )}
          </div>
        </div>
        <div className="row row-wrap" style={{ gap: 8 }}>
          {openable.length > 0 && (
            <button
              className="btn btn-primary"
              disabled={busyFile === openable[0].id}
              onClick={() => handleOpen(openable[0])}
            >
              {busyFile === openable[0].id ? (
                <IconRefresh size={16} className="spin" />
              ) : (
                <IconSlice size={16} />
              )}
              <span>In Bambu Studio öffnen</span>
            </button>
          )}
          <button
            className={`btn${model.is_favorite ? ' btn-primary' : ''}`}
            onClick={async () => {
              await api.post(`/api/models/${model.id}/favorite`);
              load();
            }}
          >
            <IconStar size={15} filled={Boolean(model.is_favorite)} />
            {model.is_favorite ? 'Favorit' : 'Merken'}
          </button>
          <button className="btn" onClick={() => setEditing(true)}>
            Bearbeiten
          </button>
          <button className="btn btn-danger btn-icon" onClick={removeModel} aria-label="Model löschen">
            <IconTrash size={15} />
          </button>
        </div>
      </div>

      <div className="detail-grid">
        <div className="stack">
          {showViewer ? (
            <Suspense
              fallback={
                <div className="viewer" style={{ display: 'grid', placeItems: 'center' }}>
                  <span className="faint">3D-Vorschau wird geladen …</span>
                </div>
              }
            >
              <ModelViewer
                key={preview!.id}
                fileId={preview!.id}
                onUnavailable={() =>
                  setNoGeometry((prev) => new Set(prev).add(preview!.id))
                }
              />
            </Suspense>
          ) : previewImage ? (
            <div className="viewer" style={{ display: 'grid', placeItems: 'center' }}>
              <img
                src={`/api/thumbs/${previewImage}`}
                alt=""
                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
              />
            </div>
          ) : (
            <div className="viewer" style={{ display: 'grid', placeItems: 'center' }}>
              <IconLibrary size={40} className="faint" />
            </div>
          )}

          {viewableFiles.length > 1 && (
            <div className="chip-row">
              {viewableFiles.map((file) => (
                <span
                  key={file.id}
                  className={`chip${preview?.id === file.id ? ' on' : ''}`}
                  onClick={() => setPreview(file)}
                >
                  {file.orig_name}
                  {noGeometry.has(file.id) && <span className="faint">ohne 3D</span>}
                </span>
              ))}
            </div>
          )}

          {model.description && (
            <div className="panel">
              <div className="panel-title">
                <h2>Beschreibung</h2>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-muted)' }}>{model.description}</div>
            </div>
          )}

          {model.notes && (
            <div className="panel">
              <div className="panel-title">
                <h2>Notizen</h2>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-muted)' }}>{model.notes}</div>
            </div>
          )}
        </div>

        <div className="stack">
          {openable.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <h2>{downloadMode ? 'Zum Drucken holen' : 'In Bambu Studio öffnen'}</h2>
                {printReady.length > 0 && (
                  <span className="faint" style={{ fontSize: 12 }}>
                    {printReady.length} druckfertig
                  </span>
                )}
              </div>

              <div className="stack" style={{ gap: 8 }}>
                {openable.map((file, index) => {
                  const ready = file.kind !== 'stl';
                  return (
                    <button
                      key={file.id}
                      // Der erste Eintrag ist der naheliegende — 3MF vor STL.
                      className={index === 0 ? 'btn btn-primary' : 'btn'}
                      style={{ justifyContent: 'space-between', width: '100%' }}
                      disabled={busyFile === file.id}
                      onClick={() => handleOpen(file)}
                    >
                      <span className="row" style={{ gap: 8, minWidth: 0 }}>
                        <IconSlice size={15} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.orig_name}</span>
                      </span>
                      <span style={{ fontSize: 11.5, opacity: 0.8, whiteSpace: 'nowrap' }}>
                        {file.meta?.totalPrediction
                          ? formatDuration(file.meta.totalPrediction)
                          : ready
                            ? 'druckfertig'
                            : 'slicen'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>
                {openMode === 'helper' && (
                  <>
                    Der BambuGarden-Helfer auf deinem Rechner holt die Datei und startet Bambu
                    Studio. Fehlt er, wird er beim Klick angeboten.
                  </>
                )}
                {openMode === 'download' && (
                  <>
                    Lädt die Datei herunter; ein Doppelklick öffnet sie in Bambu Studio. Ohne
                    Download-Ordner geht es über den Helfer — siehe Einstellungen.
                  </>
                )}
                {openMode === 'protocol' && (
                  <>
                    Ruft <span className="mono">bambustudio://</span> auf. Bambu Studio lehnt
                    Adressen außerhalb seiner eigenen Server allerdings ab — dann auf den Helfer
                    umstellen.
                  </>
                )}
              </div>
            </div>
          )}

          <div className="panel">
            <div className="panel-title">
              <h2>Dateien</h2>
              <button className="btn btn-sm" onClick={() => addFilesRef.current?.click()}>
                <IconPlus size={13} />
                Hinzufügen
              </button>
              <input
                ref={addFilesRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {files.length === 0 && <div className="faint">Noch keine Dateien.</div>}

            {files.map((file) => (
              <div className="file-row" key={file.id}>
                <IconFile size={16} className="faint" />
                <div className="file-row-main">
                  <div className="row" style={{ gap: 8 }}>
                    <span className="file-name">{file.orig_name}</span>
                    {kindBadge(file.kind)}
                  </div>
                  <div className="file-sub">
                    {fileFacts(file).map((fact) => (
                      <span key={fact}>{fact}</span>
                    ))}
                  </div>
                </div>
                {OPENABLE.has(file.kind) && (
                  <button
                    className="btn btn-ghost btn-icon"
                    onClick={() => handleOpen(file)}
                    disabled={busyFile === file.id}
                    aria-label={downloadMode ? 'Zum Drucken herunterladen' : 'In Bambu Studio öffnen'}
                    title={
                      !downloadMode
                        ? 'In Bambu Studio öffnen'
                        : file.kind === 'stl'
                          ? 'Zum Slicen herunterladen'
                          : 'Druckfertige Datei herunterladen'
                    }
                    style={{ color: 'var(--accent)' }}
                  >
                    <IconSlice size={15} />
                  </button>
                )}
                <a
                  className="btn btn-ghost btn-icon"
                  href={`/api/files/${file.id}/download`}
                  aria-label="Herunterladen"
                  title="Herunterladen"
                >
                  <IconDownload size={15} />
                </a>
                <button
                  className="btn btn-ghost btn-icon"
                  onClick={() => removeFile(file)}
                  aria-label="Löschen"
                  title="Löschen"
                >
                  <IconTrash size={15} />
                </button>
              </div>
            ))}
          </div>

          {model.tags.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <h2>Tags</h2>
              </div>
              <div className="chip-row">
                {model.tags.map((tag) => (
                  <span className="chip" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {prints.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <h2>Druckhistorie</h2>
                <span className="faint" style={{ fontSize: 12 }}>
                  {prints.filter((p) => p.status === 'finished').length}× gedruckt
                </span>
              </div>
              {prints.map((print) => {
                const plate = print.file_id ? files.find((f) => f.id === print.file_id) : undefined;
                return (
                  <div className="row" key={print.id} style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', gap: 8 }}>
                    <IconClock size={14} className="faint" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.5 }}>{formatDateTime(print.started_at)}</div>
                      <div className="faint" style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {print.printer_name ?? 'Unbekannter Drucker'} · {formatDuration(print.duration_s)}
                        {print.file_name && ` · ${print.file_name}`}
                      </div>
                    </div>
                    {plate && (
                      <button
                        className="btn btn-sm"
                        disabled={busyFile === plate.id}
                        onClick={() => handleOpen(plate)}
                        title={`Platte „${plate.orig_name}“ in Bambu Studio öffnen`}
                      >
                        <IconSlice size={12} />
                        Platte
                      </button>
                    )}
                    <span className={`status-pill status-${print.status === 'finished' ? 'printed' : print.status === 'failed' ? 'rejected' : 'planned'}`}>
                      {print.status === 'finished' ? 'Fertig' : print.status === 'failed' ? 'Fehler' : 'Läuft'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {share && <ShareDialog link={share} onClose={() => setShare(null)} />}

      {helperPrompt && (
        <HelperDialog
          link={helperPrompt.link}
          name={helperPrompt.file.orig_name}
          error={helperPrompt.error}
          onClose={() => setHelperPrompt(null)}
          onReady={() => {
            const { file } = helperPrompt;
            setHelperPrompt(null);
            void handleOpen(file);
          }}
        />
      )}

      {editing && (
        <EditDialog
          model={model}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
    </>
  );
}

function EditDialog({
  model,
  onClose,
  onSaved,
}: {
  model: ModelSummary & { notes: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(model.title);
  const [description, setDescription] = useState(model.description);
  const [notes, setNotes] = useState(model.notes ?? '');
  const [sourceUrl, setSourceUrl] = useState(model.source_url ?? '');
  const [designer, setDesigner] = useState(model.designer ?? '');
  const [tags, setTags] = useState(model.tags.join(', '));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api.patch(`/api/models/${model.id}`, {
        title,
        description,
        notes,
        sourceUrl,
        designer,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      });
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Model bearbeiten"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            Speichern
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="ed-title">Titel</label>
        <input id="ed-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ed-desc">Beschreibung</label>
        <textarea id="ed-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ed-notes">Notizen (Druckeinstellungen, Erfahrungen)</label>
        <textarea id="ed-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="ed-source">Quelle</label>
          <input id="ed-source" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ed-designer">Designer</label>
          <input id="ed-designer" value={designer} onChange={(e) => setDesigner(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="ed-tags">Tags</label>
        <input id="ed-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
      </div>
    </Modal>
  );
}
