import { useState } from 'react';
import { setOpenMode, type ShareLink } from '../lib/bambu';
import { IconCopy, IconDownload, IconSlice } from './Icons';
import Modal from './Modal';

/**
 * Wird nach dem Protokoll-Aufruf gezeigt. Der Browser meldet nicht zurück, ob
 * Bambu Studio tatsächlich gestartet ist — deshalb hier immer ein Ausweg.
 */
export default function ShareDialog({ link, onClose }: { link: ShareLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [switched, setSwitched] = useState(false);

  return (
    <Modal title="In Bambu Studio öffnen" onClose={onClose}>
      <div className="alert alert-info">
        Bambu Studio sollte sich jetzt öffnen.
      </div>

      <div className="alert alert-error">
        <strong>Meldet Bambu Studio „bitte laden Sie die Datei herunter“?</strong>
        <div style={{ marginTop: 6 }}>
          Dann greift dessen Sperre für fremde Adressen: Bambu Studio lädt über{' '}
          <span className="mono">bambustudio://</span> nur von seinen eigenen Servern
          (MakerWorld) und weist selbstgehostete Instanzen ab. Das lässt sich von hier aus
          nicht umgehen — der Download unten führt zum selben Ziel.
        </div>
        {!switched ? (
          <button
            className="btn btn-sm"
            style={{ marginTop: 9 }}
            onClick={() => {
              setOpenMode('download');
              setSwitched(true);
            }}
          >
            Künftig direkt herunterladen
          </button>
        ) : (
          <div style={{ marginTop: 9 }}>
            Umgestellt — Klicks auf „In Bambu Studio öffnen“ laden die Datei jetzt direkt
            herunter. Änderbar unter Einstellungen.
          </div>
        )}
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
        <a className="btn btn-primary" href={link.downloadUrl}>
          <IconDownload size={14} />
          Datei herunterladen
        </a>
        <a className="btn" href={link.bambuStudioUrl}>
          <IconSlice size={14} />
          Erneut versuchen
        </a>
      </div>

      <div className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>
        Ein Doppelklick auf die heruntergeladene Datei öffnet sie über die Dateizuordnung in
        Bambu Studio.
      </div>
    </Modal>
  );
}
