import { useState } from 'react';
import { api } from '../lib/api';

export default function FirefoxExtension() {
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function changeKey(revoke: boolean) {
    setBusy(true);
    try {
      if (revoke) {
        await api.del('/api/extension/key');
        setCode('');
        setMessage('Zugriff der Erweiterung widerrufen.');
      } else {
        const { key } = await api.post<{ key: string }>('/api/extension/key');
        setCode(window.location.origin + '/#' + key);
        setMessage('Code in der Firefox-Erweiterung einfügen und die gewünschten Importe aktivieren.');
      }
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <section className="panel" id="firefox">
      <h2>Firefox-Erweiterung</h2>
      <p>Sichert MakerWorld-Druckprofile sowie STL-, 3MF- und ZIP-Downloads (z. B. Printables, Thingiverse, Cults3D)
        als komplette Projekte in der gemeinsamen Bibliothek. Jede Person verbindet ihr eigenes Konto.</p>
      <div className="row row-wrap" style={{ gap: 8, marginBottom: 12 }}>
        <a className="btn btn-primary" href="/bambugarden-firefox.xpi">In Firefox installieren</a>
        <a className="btn" href="/bambugarden-firefox.zip" download>ZIP herunterladen</a>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Klick auf <strong>In Firefox installieren</strong> öffnet direkt den Firefox-Installationsdialog
        (signiertes Add-on, bleibt dauerhaft erhalten — unter Linux &amp; Windows). Danach unten einen
        Verbindungscode erzeugen und im BambuGarden-Icon in der Firefox-Leiste einfügen.
      </p>
      <p>Ein neuer Code ersetzt den bisherigen Code dieses Kontos.</p>
      <div className="row row-wrap">
        <button className="btn" onClick={() => changeKey(false)} disabled={busy}>Verbindungscode erzeugen</button>
        <button className="btn" onClick={() => changeKey(true)} disabled={busy}>Zugriff widerrufen</button>
      </div>
      {message && <p role="status">{message}</p>}
      {code && <input aria-label="Verbindungscode" readOnly value={code} onFocus={event => event.target.select()} />}
    </section>
  );
}
