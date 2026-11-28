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
      <a className="btn" href="/bambugarden-firefox.zip" download>Erweiterung herunterladen</a>
      <p>Zum Testen in Firefox <code>about:debugging#/runtime/this-firefox</code> öffnen,
        „Temporäres Add-on laden“ wählen und die ZIP-Datei auswählen. Nach einem Firefox-Neustart
        erneut laden. Für die dauerhafte Installation benötigt das Paket eine Mozilla-Signatur.</p>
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
