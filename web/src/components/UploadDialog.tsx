import { useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes } from '../lib/format';
import { IconFile, IconTrash, IconUpload } from './Icons';
import Modal from './Modal';

const ACCEPT = '.stl,.3mf,.gcode,.bgcode,.png,.jpg,.jpeg,.webp,.zip,.step,.f3d';

export default function UploadDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (modelId: number) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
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

  function addFiles(incoming: FileList | null) {
    if (!incoming?.length) return;
    const list = Array.from(incoming);
    setFiles((prev) => [...prev, ...list]);
    if (!title) setTitle(list[0].name.replace(/\.[^.]+$/, ''));
  }

  async function submit() {
    if (!files.length) return;
    setBusy(true);
    setError('');

    try {
      const form = new FormData();
      form.append('title', title.trim() || files[0].name.replace(/\.[^.]+$/, ''));
      form.append('description', description);
      form.append('sourceUrl', sourceUrl);
      form.append('designer', designer);
      form.append('tags', tags);

      // Für STL-only Uploads im Browser ein Vorschaubild rendern, damit die
      // Bibliothek nicht nur graue Kacheln zeigt.
      const stl = files.find((f) => f.name.toLowerCase().endsWith('.stl'));
      const hasThreeMf = files.some((f) => f.name.toLowerCase().endsWith('.3mf'));
      if (stl && !hasThreeMf) {
        setStatus('Vorschaubild wird gerendert …');
        // three.js erst hier laden — es ist mit Abstand die größte Abhängigkeit.
        const { renderStlThumbnail } = await import('../lib/three-scene');
        const thumbnail = await renderStlThumbnail(stl);
        if (thumbnail) form.append('thumbnail', thumbnail, 'thumb.png');
      }

      setStatus('Dateien werden hochgeladen …');
      for (const file of files) form.append('files', file, file.name);

      const result = await api.upload<{ id: number }>('/api/upload', form);
      onDone(result.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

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
            {busy ? status || 'Lädt …' : `${files.length || ''} Datei${files.length === 1 ? '' : 'en'} hochladen`}
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}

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
          STL, 3MF, G-Code oder Bilder — auch mehrere auf einmal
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
                <div className="file-sub">{formatBytes(file.size)}</div>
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
          </div>
        </div>
      )}

      <div className="field">
        <label htmlFor="up-title">Titel</label>
        <input id="up-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z.B. Filament-Halter V2" />
      </div>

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
