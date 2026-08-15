import { useState } from 'react';
import type { ShareLink } from '../lib/bambu';
import { IconCopy, IconDownload, IconSlice } from './Icons';
import Modal from './Modal';

/**
 * Wird nach dem Protokoll-Aufruf gezeigt. Der Browser meldet nicht zurück, ob
 * Bambu Studio tatsächlich gestartet ist — deshalb hier immer ein Ausweg.
 */
export default function ShareDialog({ link, onClose }: { link: ShareLink; onClose: () => void }) {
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
