import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type Printer, type PrintRecord, type SdFile } from '../lib/api';
import { formatBytes } from '../lib/format';
import { useToast } from '../lib/toast';
import { IconCheck, IconImport, IconRefresh, IconSearch } from './Icons';
import Modal from './Modal';

export default function SdCardDialog({
  printer,
  linkToPrint,
  onClose,
  onUpdated,
}: {
  printer: Printer;
  linkToPrint?: PrintRecord | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const toast = useToast();
  const [hasAccess, setHasAccess] = useState(Boolean(printer.has_sd_access));
  const [host, setHost] = useState(printer.host ?? '');
  const [accessCode, setAccessCode] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  const [files, setFiles] = useState<SdFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'3mf' | 'gcode' | 'all'>(linkToPrint ? 'all' : '3mf');
  const [search, setSearch] = useState(
    linkToPrint
      ? (linkToPrint.task_name || '').replace(/\.gcode\.3mf$/i, '').replace(/\.(3mf|gcode)$/i, '').slice(0, 32)
      : '',
  );
  const [importing, setImporting] = useState<string | null>(null);
  const [catchUp, setCatchUp] = useState<{ running: boolean; linked: number; skipped: number; failed: number } | null>(
    null,
  );

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get<{ files: SdFile[] }>(`/api/printers/${printer.id}/sd-files`);
      setFiles(data.files);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [printer.id]);

  useEffect(() => {
    if (hasAccess) void loadFiles();
  }, [hasAccess, loadFiles]);

  async function saveCreds(event: React.FormEvent) {
    event.preventDefault();
    if (!host.trim() || !accessCode.trim()) return;
    setSavingCreds(true);
    setError('');
    try {
      await api.patch(`/api/printers/${printer.id}`, {
        host: host.trim(),
        accessCode: accessCode.trim(),
      });
      setHasAccess(true);
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingCreds(false);
    }
  }

  async function importFile(file: SdFile) {
    setImporting(file.path);
    setError('');
    try {
      await api.post(`/api/printers/${printer.id}/sd-import`, {
        path: file.path,
        modelId: linkToPrint?.model_id ?? null,
        printId: linkToPrint?.id ?? null,
      });
      setFiles((prev) => prev.map((f) => (f.path === file.path ? { ...f, inLibrary: true } : f)));
      toast(
        file.kind === 'gcode'
          ? `„${file.name}“ gzip-komprimiert in die Bibliothek gesichert`
          : `„${file.name}“ in die Bibliothek gesichert`,
        'ok',
      );
      onUpdated();
      if (linkToPrint) onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(null);
    }
  }

  /** Ältere, noch nicht verknüpfte Drucke portionsweise von der Karte holen. */
  async function catchUpPrints() {
    const totals = { linked: 0, skipped: 0, failed: 0 };
    setCatchUp({ running: true, ...totals });
    setError('');
    try {
      let after = 0;
      for (;;) {
        const step = await api.post<{ linked: number; skipped: number; failed: number; lastId: number; more: boolean }>(
          `/api/printers/${printer.id}/archive-missing`,
          { after },
        );
        totals.linked += step.linked;
        totals.skipped += step.skipped;
        totals.failed += step.failed;
        setCatchUp({ running: step.more, ...totals });
        if (!step.more) break;
        after = step.lastId;
      }
      toast(
        totals.linked > 0
          ? `${totals.linked} ältere Drucke gesichert und verknüpft`
          : 'Keine weiteren Drucke auf der SD-Karte gefunden',
        totals.linked > 0 ? 'ok' : 'info',
      );
      onUpdated();
      void loadFiles();
    } catch (err) {
      setError((err as Error).message);
      setCatchUp((prev) => (prev ? { ...prev, running: false } : null));
    }
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (filter !== 'all' && f.kind !== filter) return false;
      if (q && !f.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, filter, search]);

  const count3mf = files.filter((f) => f.kind === '3mf').length;
  const countGcode = files.filter((f) => f.kind === 'gcode').length;

  return (
    <Modal
      title={
        linkToPrint
          ? `Von SD-Karte sichern — ${linkToPrint.task_name}`
          : `SD-Karte — ${printer.name}`
      }
      onClose={onClose}
      wide
    >
      {error && <div className="alert alert-error">{error}</div>}

      {!hasAccess ? (
        <form onSubmit={saveCreds}>
          <div className="alert alert-info">
            Für den SD-Karten-Zugriff per FTPS (funktioniert auch im Cloud-Modus!) braucht
            BambuGarden einmalig die lokale IP-Adresse und den 8-stelligen Access-Code vom
            Drucker-Display.
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="sd-host">Lokale IP-Adresse</label>
              <input
                id="sd-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.42"
                className="mono"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sd-code">Access-Code</label>
              <input
                id="sd-code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="12345678"
                className="mono"
                required
              />
            </div>
          </div>
          <button className="btn btn-primary" disabled={savingCreds}>
            {savingCreds ? 'Verbinde …' : 'Speichern & SD-Karte laden'}
          </button>
        </form>
      ) : (
        <>
          <div className="row row-wrap" style={{ gap: 8, marginBottom: 12 }}>
            <div className="search" style={{ flex: 1, minWidth: 180 }}>
              <IconSearch size={14} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Dateien auf der SD-Karte suchen …"
              />
            </div>
            <button className="chip" onClick={() => setFilter('3mf')} style={filter === '3mf' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              .3mf ({count3mf})
            </button>
            <button className="chip" onClick={() => setFilter('gcode')} style={filter === 'gcode' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              .gcode ({countGcode})
            </button>
            <button className="chip" onClick={() => setFilter('all')} style={filter === 'all' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              Alle ({files.length})
            </button>
            <button className="btn btn-ghost btn-icon" onClick={loadFiles} disabled={loading} title="Neu laden">
              <IconRefresh size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>

          <div className="faint" style={{ fontSize: 11.5, marginBottom: 10 }}>
            Tipp: <strong>.gcode</strong>-Dateien werden beim Sichern automatisch gzip-komprimiert (~80 % kleiner) und beim Öffnen in Bambu Studio wieder entpackt.
          </div>

          {!linkToPrint && (
            <div className="alert alert-info" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                Nach jedem Druck sichert BambuGarden die gedruckte Platte automatisch von hier und verknüpft
                sie mit dem Druck. Ältere Drucke lassen sich nachholen, solange ihre Datei noch auf der Karte liegt.
                {catchUp && (
                  <div style={{ marginTop: 4, fontWeight: 600 }}>
                    {catchUp.running ? 'Läuft … ' : 'Fertig: '}
                    {catchUp.linked} gesichert
                    {catchUp.skipped > 0 && ` · ${catchUp.skipped} nicht auf der Karte oder Kalibrierung`}
                    {catchUp.failed > 0 && ` · ${catchUp.failed} fehlgeschlagen`}
                  </div>
                )}
              </div>
              <button className="btn btn-sm" onClick={catchUpPrints} disabled={catchUp?.running || importing !== null}>
                <IconImport size={13} />
                {catchUp?.running ? 'Holt nach …' : 'Ältere Drucke nachholen'}
              </button>
            </div>
          )}

          {loading ? (
            <div className="empty">Lese SD-Karte von {printer.host} …</div>
          ) : visible.length === 0 ? (
            <div className="empty">Keine passenden Dateien gefunden.</div>
          ) : (
            <div className="sd-file-list">
              {visible.map((file) => (
                <div className="file-row" key={file.path}>
                  <span className={`badge ${file.kind === '3mf' ? 'badge-3mf' : 'badge-gcode'}`}>
                    {file.kind}
                  </span>
                  <div className="file-row-main">
                    <div className="file-name" title={file.path}>
                      {file.name}
                    </div>
                    <div className="file-sub">
                      <span>{formatBytes(file.size)}</span>
                      <span>· {file.date}</span>
                      <span>· {file.dir}</span>
                    </div>
                  </div>
                  {file.inLibrary && !linkToPrint ? (
                    <span className="row faint" style={{ gap: 4, fontSize: 12 }}>
                      <IconCheck size={13} />
                      Gesichert
                    </span>
                  ) : (
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={importing !== null}
                      onClick={() => importFile(file)}
                    >
                      <IconImport size={13} />
                      {importing === file.path ? 'Lädt …' : linkToPrint ? 'Sichern & verknüpfen' : 'Sichern'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
