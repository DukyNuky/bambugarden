import { useState } from 'react';
import { setOpenMode, type ShareLink } from '../lib/bambu';
import { bambugardenUri, probeHelper } from '../lib/helper';
import HelperInstall from './HelperInstall';
import { IconDownload, IconRefresh } from './Icons';
import Modal from './Modal';

/**
 * Geht auf, wenn im Helfer-Modus kein Helfer antwortet. Endet nie in einer
 * Sackgasse: der Download führt zum selben Ziel, nur mit einem Klick mehr.
 */
export default function HelperDialog({
  link,
  name,
  error,
  onClose,
  onReady,
}: {
  link: ShareLink;
  name: string;
  error?: string;
  onClose: () => void;
  /** Der Helfer meldet sich doch — der Aufrufer kann das Öffnen wiederholen. */
  onReady: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [stillMissing, setStillMissing] = useState(false);
  const [switched, setSwitched] = useState(false);

  async function check() {
    setChecking(true);
    setStillMissing(false);
    const found = await probeHelper();
    setChecking(false);

    if (found) onReady();
    else setStillMissing(true);
  }

  return (
    <Modal title="In Bambu Studio öffnen" onClose={onClose}>
      {error ? (
        <div className="alert alert-error">
          <strong>Der Helfer läuft, konnte die Datei aber nicht öffnen.</strong>
          <div style={{ marginTop: 6 }}>{error}</div>
        </div>
      ) : (
        <div className="alert alert-info">
          Auf diesem Rechner läuft kein BambuGarden-Helfer. Er ist einmal zu installieren und
          öffnet Druckfiles danach direkt in Bambu Studio — ohne dass etwas im Download-Ordner
          liegen bleibt.
        </div>
      )}

      {!error && <HelperInstall />}

      {stillMissing && (
        <div className="alert alert-error" style={{ marginTop: 14 }}>
          Es meldet sich noch immer nichts auf <span className="mono">127.0.0.1:8477</span>. Läuft
          der Dienst? <span className="mono">systemctl --user status bambugarden-helper</span>
          <div style={{ marginTop: 9 }}>
            Ist der Helfer installiert, aber der Dienst gestoppt, geht es auch über die
            Dateizuordnung:
          </div>
          <a
            className="btn btn-sm"
            style={{ marginTop: 8 }}
            href={bambugardenUri(link.downloadUrl, name)}
          >
            Über die Dateizuordnung öffnen
          </a>
        </div>
      )}

      <div className="row row-wrap" style={{ marginTop: 18 }}>
        <a className="btn btn-primary" href={link.downloadUrl}>
          <IconDownload size={14} />
          {name ? 'Datei herunterladen' : 'Herunterladen'}
        </a>
        <button className="btn" onClick={check} disabled={checking}>
          <IconRefresh size={14} className={checking ? 'spin' : undefined} />
          {checking ? 'Prüfe …' : 'Erneut prüfen'}
        </button>
      </div>

      {!switched ? (
        <button
          className="btn btn-ghost btn-sm"
          style={{ marginTop: 10, paddingLeft: 0 }}
          onClick={() => {
            setOpenMode('download');
            setSwitched(true);
          }}
        >
          Künftig direkt herunterladen, nicht mehr fragen
        </button>
      ) : (
        <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>
          Umgestellt — Klicks laden die Datei jetzt direkt herunter. Änderbar unter Einstellungen.
        </div>
      )}
    </Modal>
  );
}
