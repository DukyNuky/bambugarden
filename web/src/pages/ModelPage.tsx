import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  IconArrowLeft,
  IconClock,
  IconCopy,
  IconDownload,
  IconExternal,
  IconFile,
  IconLibrary,
  IconPlus,
  IconSlice,
  IconStar,
  IconTrash,
} from '../components/Icons';
import Modal from '../components/Modal';
import { api, type ModelSummary, type PrintRecord, type StoredFile } from '../lib/api';
import { openInBambuStudio, type ShareLink } from '../lib/bambu';
import { formatBytes, formatDate, formatDuration, formatDateTime } from '../lib/format';

// three.js macht den Großteil des Bundles aus und wird nur für STL-Vorschauen gebraucht.
const StlViewer = lazy(() => import('../components/StlViewer'));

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

  if (meta.totalPrediction) facts.push(`≈ ${formatDuration(meta.totalPrediction)}`);
  if (meta.totalWeight) facts.push(`${meta.totalWeight} g`);
  if (meta.filamentTypes?.length) facts.push(meta.filamentTypes.join(' + '));
  if (meta.layerHeight) facts.push(`${meta.layerHeight} mm Schicht`);
  if (meta.triangles) facts.push(`${meta.triangles.toLocaleString('de-DE')} Dreiecke`);
  if (meta.bbox) facts.push(`${meta.bbox.x} × ${meta.bbox.y} × ${meta.bbox.z} mm`);

  return facts;
}

function ShareDialog({ link, onClose }: { link: ShareLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  return (
    <Modal title="In Bambu Studio öffnen" onClose={onClose}>
      <div className="alert alert-info">
        Bambu Studio sollte sich jetzt öffnen. Passiert nichts, ist es entweder nicht installiert oder
        der Browser hat den Protokoll-Aufruf blockiert — dann hilft der direkte Download.
      </div>

      <div className="field">
        <label>Download-Link (gültig für {link.expiresInMinutes} Minuten)</label>
        <div className="row">
          <input readOnly value={link.downloadUrl} className="mono" onFocus={(e) => e.target.select()} />
          <button
            className="btn"
            onClick={() => {
              navigator.clipboard.writeText(link.downloadUrl);
              setCopied(true);
            }}
          >
            <IconCopy size={14} />
            {copied ? 'Kopiert' : 'Kopieren'}
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 8 }}>
        <a className="btn" href={link.bambuStudioUrl}>
          <IconSlice size={14} />
          Erneut versuchen
        </a>
        <a className="btn" href={link.downloadUrl}>
          <IconDownload size={14} />
          Stattdessen herunterladen
        </a>
      </div>
    </Modal>
  );
}

export default function ModelPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<StoredFile | null>(null);
  const [share, setShare] = useState<ShareLink | null>(null);
  const [editing, setEditing] = useState(false);
  const [busyFile, setBusyFile] = useState<number | null>(null);
  const addFilesRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Detail>(`/api/models/${id}`);
      setDetail(data);
      setPreview((current) => current ?? data.files.find((f) => f.kind === 'stl') ?? null);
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
      setShare(await openInBambuStudio(file.id));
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
  const printable = files.filter((f) => f.kind === '3mf' || f.kind === 'gcode');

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
        <div className="row">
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
          {preview?.kind === 'stl' ? (
            <Suspense fallback={<div className="viewer" style={{ display: 'grid', placeItems: 'center' }}><span className="faint">3D-Vorschau wird geladen …</span></div>}>
              <StlViewer fileId={preview.id} />
            </Suspense>
          ) : model.thumb ? (
            <div className="viewer" style={{ display: 'grid', placeItems: 'center' }}>
              <img src={`/api/thumbs/${model.thumb}`} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            </div>
          ) : (
            <div className="viewer" style={{ display: 'grid', placeItems: 'center' }}>
              <IconLibrary size={40} className="faint" />
            </div>
          )}

          {files.filter((f) => f.kind === 'stl').length > 1 && (
            <div className="chip-row">
              {files
                .filter((f) => f.kind === 'stl')
                .map((file) => (
                  <span
                    key={file.id}
                    className={`chip${preview?.id === file.id ? ' on' : ''}`}
                    onClick={() => setPreview(file)}
                  >
                    {file.orig_name}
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
          {printable.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <h2>Drucken</h2>
                <span className="faint" style={{ fontSize: 12 }}>
                  {printable.length} druckfertige Datei{printable.length === 1 ? '' : 'en'}
                </span>
              </div>
              <div className="stack" style={{ gap: 8 }}>
                {printable.map((file) => (
                  <button
                    key={file.id}
                    className="btn btn-primary"
                    style={{ justifyContent: 'space-between', width: '100%' }}
                    disabled={busyFile === file.id}
                    onClick={() => handleOpen(file)}
                  >
                    <span className="row" style={{ gap: 8, minWidth: 0 }}>
                      <IconSlice size={15} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.orig_name}</span>
                    </span>
                    {file.meta?.totalPrediction && (
                      <span style={{ fontSize: 12, opacity: 0.8 }}>{formatDuration(file.meta.totalPrediction)}</span>
                    )}
                  </button>
                ))}
              </div>
              <div className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>
                Öffnet die Datei über <span className="mono">bambustudio://</span> direkt im Slicer.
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
              </div>
              {prints.map((print) => (
                <div className="row" key={print.id} style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                  <IconClock size={14} className="faint" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5 }}>{formatDateTime(print.started_at)}</div>
                    <div className="faint" style={{ fontSize: 11.5 }}>
                      {print.printer_name ?? 'Unbekannter Drucker'} · {formatDuration(print.duration_s)}
                    </div>
                  </div>
                  <span className={`status-pill status-${print.status === 'finished' ? 'printed' : print.status === 'failed' ? 'rejected' : 'planned'}`}>
                    {print.status === 'finished' ? 'Fertig' : print.status === 'failed' ? 'Fehler' : 'Läuft'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {share && <ShareDialog link={share} onClose={() => setShare(null)} />}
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
