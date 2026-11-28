import { useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes } from '../lib/format';
import { IconFile, IconLibrary, IconSlice, IconTrash, IconUpload } from './Icons';
import Modal from './Modal';

const ACCEPT = '.stl,.3mf,.gcode,.bgcode,.png,.jpg,.jpeg,.webp,.zip,.step,.f3d';

/** Rendern kostet Zeit; bei sehr vielen Dateien nur die ersten Vorschauen bauen. */
const MAX_THUMBNAILS = 12;

type ImportMode = 'project' | 'single';

type UploadResult = {
  mode: ImportMode;
  id: number | null;
  models?: { id: number; title: string }[];
};

function titleFromFilename(name: string): string {
  return (
    name
      .replace(/\.gcode\.3mf$/i, '')
      .replace(/\.[^.]+$/, '')
      .replace(/_+/g, ' ')
      .trim() || name
  );
}

function ModeCard({
  active,
  onClick,
  icon,
  title,
  description,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        flex: 1,
        textAlign: 'left',
        padding: '12px 14px',
        borderRadius: 'var(--radius)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--border-strong)'}`,
        background: active ? 'var(--accent-dim)' : 'var(--panel)',
        color: 'var(--text)',
        cursor: 'pointer',
        font: 'inherit',
        transition: 'all .12s',
      }}
    >
      <div className="row" style={{ gap: 8, color: active ? 'var(--accent)' : 'var(--text-muted)' }}>
        {icon}
        <span style={{ fontWeight: 600, fontSize: 13 }}>{title}</span>
      </div>
      <div className="faint" style={{ fontSize: 11.5, marginTop: 4, lineHeight: 1.4 }}>
        {description}
      </div>
    </button>
  );
}

export default function UploadDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (result: UploadResult) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<ImportMode>('project');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [designer, setDesigner] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const stlFiles = useMemo(() => files.filter((f) => f.name.toLowerCase().endsWith('.stl')), [files]);
  const perFileTitles = mode === 'single' && files.length > 1;

  function addFiles(incoming: FileList | null) {
    if (!incoming?.length) return;
    const list = Array.from(incoming);
    setFiles((prev) => [...prev, ...list]);
    if (!title) setTitle(titleFromFilename(list[0].name));
  }

  async function submit() {
    if (!files.length) return;
    setBusy(true);
    setError('');

    try {
      const form = new FormData();
      form.append('mode', mode);
      form.append('title', title.trim());
      form.append('description', description);
      form.append('sourceUrl', sourceUrl);
      form.append('designer', designer);
      form.append('tags', tags);

      // Vorschaubilder für STLs im Browser rendern — 3MFs bringen ihr eigenes mit.
      if (stlFiles.length) {
        const { renderStlThumbnail } = await import('../lib/three-scene');
        const targets = stlFiles.slice(0, MAX_THUMBNAILS);

        for (const [index, file] of targets.entries()) {
          setStatus(`Vorschau ${index + 1}/${targets.length} …`);
          const thumbnail = await renderStlThumbnail(file);
          if (thumbnail) form.append('thumbnail', thumbnail, `${file.name}.png`);
        }
      }

      setStatus('Dateien werden hochgeladen …');
      for (const file of files) form.append('files', file, file.name);

      onDone(await api.upload<UploadResult>('/api/upload', form));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  const buttonLabel =
    mode === 'single' && files.length > 1
      ? `${files.length} Models anlegen`
      : `${files.length || ''} Datei${files.length === 1 ? '' : 'en'} hochladen`;

  return (
    <Modal
      title="Dateien hinzufügen"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || !files.length}>
            {busy ? status || 'Lädt …' : buttonLabel}
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}

      <div className="row" style={{ gap: 10, marginBottom: 18, alignItems: 'stretch' }}>
        <ModeCard
          active={mode === 'project'}
          onClick={() => setMode('project')}
          icon={<IconLibrary size={15} />}
          title="Projekt"
          description="Alle Dateien gehören zusammen und landen in einem Model — z.B. STL, geslicte 3MF und ein Foto."
        />
        <ModeCard
          active={mode === 'single'}
          onClick={() => setMode('single')}
          icon={<IconSlice size={15} />}
          title="Einzeln"
          description="Jede Datei wird ein eigenes Model mit dem Dateinamen als Titel. Für Stapel unabhängiger Druckdateien."
        />
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        style={{
          border: `2px dashed ${dragging ? 'var(--accent)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--radius-lg)',
          padding: '30px 20px',
          textAlign: 'center',
          cursor: 'pointer',
          background: dragging ? 'var(--accent-dim)' : 'transparent',
          transition: 'all .14s',
          marginBottom: 16,
        }}
      >
        <IconUpload size={26} className="faint" />
        <div style={{ marginTop: 8, fontWeight: 500 }}>Dateien hierher ziehen</div>
        <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
          STL, 3MF, ZIP (wird automatisch entpackt), G-Code oder Bilder — auch mehrere auf einmal
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          {files.map((file, index) => (
            <div className="file-row" key={`${file.name}-${index}`}>
              <IconFile size={16} className="faint" />
              <div className="file-row-main">
                <div className="file-name">{file.name}</div>
                <div className="file-sub">
                  <span>{formatBytes(file.size)}</span>
                  {perFileTitles && <span>→ Model „{titleFromFilename(file.name)}“</span>}
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                aria-label="Entfernen"
              >
                <IconTrash size={15} />
              </button>
            </div>
          ))}
          <div className="faint" style={{ fontSize: 12, textAlign: 'right' }}>
            Gesamt: {formatBytes(totalSize)}
            {stlFiles.length > MAX_THUMBNAILS &&
              ` · Vorschaubilder werden für die ersten ${MAX_THUMBNAILS} STLs erzeugt`}
          </div>
        </div>
      )}

      {perFileTitles ? (
        <div className="alert alert-info">
          Es entstehen {files.length} eigenständige Models. Beschreibung, Quelle, Designer und Tags
          werden auf alle angewendet.
        </div>
      ) : (
        <div className="field">
          <label htmlFor="up-title">Titel</label>
          <input
            id="up-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="z.B. Filament-Halter V2"
          />
        </div>
      )}

      <div className="field">
        <label htmlFor="up-desc">Beschreibung</label>
        <textarea
          id="up-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Druckeinstellungen, Besonderheiten, Nacharbeit …"
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="up-source">Quelle (MakerWorld, Printables …)</label>
          <input id="up-source" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://" />
        </div>
        <div className="field">
          <label htmlFor="up-designer">Designer</label>
          <input id="up-designer" value={designer} onChange={(e) => setDesigner(e.target.value)} />
        </div>
      </div>

      <div className="field">
        <label htmlFor="up-tags">Tags (mit Komma getrennt)</label>
        <input id="up-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Werkstatt, Halterung, PETG" />
      </div>
    </Modal>
  );
}
