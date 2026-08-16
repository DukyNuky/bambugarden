import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useToast } from '../lib/toast';
import { IconCheck, IconLink, IconSparkle, IconWish } from './Icons';

type LinkMeta = { title?: string; image?: string; designer?: string; source: string };
type Preview = { meta: LinkMeta; duplicate: { title: string } | null };

/** Findet Links auch dann, wenn drumherum kopierter Text steht. */
function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  return [...new Set(matches.map((url) => url.replace(/[.,;]+$/, '')))];
}

/**
 * Die Einwurfbox der Startseite: Link hineinwerfen, Vorschau prüfen, fertig.
 * Mehrere Links auf einmal sind ausdrücklich erlaubt — wer eine Sammlung aus
 * dem Chat kopiert, soll sie nicht einzeln nachtragen müssen.
 */
export default function QuickWish({ onAdded }: { onAdded?: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const urls = extractUrls(text);
  const single = urls.length === 1 ? urls[0] : null;

  // Vorschau nur bei genau einem Link — bei einer Sammlung wäre sie Lärm.
  useEffect(() => {
    if (!single) {
      setPreview(null);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<Preview>(`/api/wishlist/preview?url=${encodeURIComponent(single)}`);
        if (!cancelled) setPreview(data);
      } catch {
        if (!cancelled) setPreview(null);
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setLoadingPreview(false);
    };
  }, [single]);

  async function submit() {
    if (urls.length === 0 || busy) return;
    setBusy(true);

    let added = 0;
    const failed: string[] = [];

    for (const url of urls) {
      try {
        // Die Anmerkung gehört nur dann eindeutig zu einem Wunsch, wenn es einer ist.
        await api.post('/api/wishlist', { url, notes: urls.length === 1 ? notes : '' });
        added += 1;
      } catch (err) {
        failed.push(err instanceof ApiError && err.status === 409 ? 'steht schon drauf' : (err as Error).message);
      }
    }

    setBusy(false);

    if (added > 0) {
      toast(added === 1 ? 'Wunsch notiert.' : `${added} Wünsche notiert.`);
      setText('');
      setNotes('');
      setPreview(null);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
      onAdded?.();
    }
    if (failed.length > 0) {
      toast(
        failed.length === 1 ? failed[0] : `${failed.length} Links übersprungen: ${failed[0]}`,
        added > 0 ? 'info' : 'error',
      );
    }
  }

  const blocked = Boolean(preview?.duplicate);
  const meta = preview?.meta;

  return (
    <div className="quickwish">
      <div className="quickwish-head">
        <span className="quickwish-icon">
          <IconWish size={16} />
        </span>
        <div>
          <h2>Wunsch einwerfen</h2>
          <div className="faint" style={{ fontSize: 12 }}>
            MakerWorld-Link einfügen — Titel, Bild und Designer kommen automatisch dazu
          </div>
        </div>
      </div>

      <div className={`quickwish-input${urls.length > 0 ? ' filled' : ''}`}>
        <IconLink size={16} className="faint quickwish-input-icon" />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="https://makerworld.com/de/models/…  (mehrere Links auf einmal gehen auch)"
          rows={urls.length > 1 ? 3 : 2}
          spellCheck={false}
          onKeyDown={(e) => {
            // Enter schickt ab, solange nicht bewusst eine Zeile umgebrochen wird.
            if (e.key === 'Enter' && !e.shiftKey && urls.length <= 1) {
              e.preventDefault();
              submit();
            }
          }}
        />
      </div>

      {loadingPreview && <div className="faint quickwish-hint">Lade Vorschau …</div>}

      {preview?.duplicate && (
        <div className="alert alert-error" style={{ marginBottom: 0, marginTop: 12 }}>
          Steht schon auf der Wunschliste: „{preview.duplicate.title}“
        </div>
      )}

      {meta && !preview?.duplicate && (
        <div className="quickwish-preview">
          {meta.image ? (
            <img src={meta.image} alt="" referrerPolicy="no-referrer" />
          ) : (
            <div className="quickwish-preview-blank">
              <IconLink size={18} className="faint" />
            </div>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="quickwish-preview-title">{meta.title || 'Ohne Titel'}</div>
            {meta.designer && <div className="faint" style={{ fontSize: 12 }}>von {meta.designer}</div>}
            {meta.source === 'url' && (
              <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>
                Die Seite gibt keine Vorschau heraus — der Link wird trotzdem gespeichert.
              </div>
            )}
          </div>
        </div>
      )}

      {urls.length > 1 && (
        <div className="quickwish-multi">
          <IconSparkle size={14} className="faint" />
          <span>
            <strong>{urls.length} Links</strong> erkannt — werden alle auf einmal eingetragen.
          </span>
        </div>
      )}

      {single && !preview?.duplicate && (
        <input
          className="quickwish-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Anmerkung (optional): Wunschfarbe, Größe, wofür du es brauchst …"
        />
      )}

      <div className="quickwish-foot">
        <div className="faint" style={{ fontSize: 11.5 }}>
          {urls.length === 0 ? 'Strg + V genügt.' : 'Wer vorschlägt, stimmt automatisch mit ab.'}
        </div>
        <button
          className={`btn btn-primary${done ? ' quickwish-done' : ''}`}
          onClick={submit}
          disabled={busy || urls.length === 0 || blocked}
        >
          {done ? <IconCheck size={15} /> : <IconWish size={15} />}
          {busy ? 'Speichert …' : done ? 'Notiert' : urls.length > 1 ? `${urls.length} Wünsche eintragen` : 'Auf die Wunschliste'}
        </button>
      </div>
    </div>
  );
}
