import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconCheck, IconCopy, IconPlus, IconTrash } from '../components/Icons';
import Modal from '../components/Modal';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, initials } from '../lib/format';
import { useToast } from '../lib/toast';

type AdminUser = {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'user';
  created_at: string;
  models: number;
  wishes: number;
};

type Invite = {
  code: string;
  role: 'admin' | 'user';
  note: string | null;
  created_at: string;
  expires_at: string | null;
  used_at: string | null;
  used_by_username: string | null;
};

function InviteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [note, setNote] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('14');
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    const result = await api.post<{ code: string }>('/api/admin/invites', {
      role,
      note,
      expiresInDays: Number(expiresInDays) || undefined,
    });
    setCreated(result.code);
    onCreated();
  }

  const registerUrl = created ? `${window.location.origin}/?code=${created}` : '';

  return (
    <Modal
      title="Einladung erstellen"
      onClose={onClose}
      footer={
        created ? (
          <button className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button className="btn btn-primary" onClick={create}>
              Code erzeugen
            </button>
          </>
        )
      }
    >
      {created ? (
        <>
          <div className="alert alert-ok">
            Code erstellt. Er gilt für genau eine Registrierung.
          </div>
          <div className="field">
            <label>Einladungscode</label>
            <div className="row">
              <input readOnly value={created} className="mono" style={{ fontSize: 16, letterSpacing: '0.05em' }} onFocus={(e) => e.target.select()} />
              <button
                className="btn"
                onClick={() => {
                  navigator.clipboard.writeText(created);
                  setCopied(true);
                }}
              >
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </button>
            </div>
          </div>
          <div className="field">
            <label>Direkter Link zum Weitergeben</label>
            <input readOnly value={registerUrl} className="mono" onFocus={(e) => e.target.select()} />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <label htmlFor="inv-role">Rolle</label>
            <select id="inv-role" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'user')}>
              <option value="user">Benutzer — Bibliothek und Wunschliste</option>
              <option value="admin">Administrator — zusätzlich Drucker und Benutzer</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="inv-days">Gültig für (Tage, 0 = unbegrenzt)</label>
            <input id="inv-days" type="number" min={0} value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="inv-note">Notiz (für wen?)</label>
            <input id="inv-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="z.B. Tobias" />
          </div>
        </>
      )}
    </Modal>
  );
}

type VariantModel = { id: number; title: string; files: number; prints: number };

type CleanupPreview = {
  groups: {
    designModelId: string;
    reason: 'design' | 'geometry' | 'both';
    title: string;
    keep: VariantModel;
    merge: VariantModel[];
  }[];
  /** Dateien, die danach doppelt lägen (gleiche Datei oder nur neu geslict). */
  duplicates: number;
  titles: { id: number; title: string; newTitle: string }[];
};

const REASONS = {
  design: 'gleiches MakerWorld-Design',
  geometry: 'gleiche Platte, nur neu geslict',
  both: 'gleiches Design und gleiche Platte',
};

/** MakerWorld-Varianten zusammenführen und aus Dateinamen gebildete Titel ersetzen. */
function LibraryCleanup() {
  const toast = useToast();
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setPreview(await api.get<CleanupPreview>('/api/admin/library/cleanup'));
  }, []);

  useEffect(() => {
    load().catch((err) => setError((err as Error).message));
  }, [load]);

  const removed = preview?.groups.reduce((sum, group) => sum + group.merge.length, 0) ?? 0;

  async function run() {
    if (!preview) return;
    const question =
      `${preview.groups.length} Gruppen zusammenführen (${removed} Models gehen darin auf), ` +
      `${preview.duplicates} doppelte Dateien entfernen und ${preview.titles.length} Titel übernehmen? ` +
      'Vorher wird die Datenbank gesichert.';
    if (!confirm(question)) return;

    setBusy(true);
    setError('');
    try {
      const result = await api.post<{
        merged: number;
        removed: number;
        duplicates: number;
        retitled: number;
        backup: string;
      }>('/api/admin/library/cleanup');
      toast(
        `${result.merged} Gruppen zusammengeführt` +
          (result.duplicates > 0 ? `, ${result.duplicates} doppelte Dateien entfernt` : '') +
          `, ${result.retitled} Titel übernommen · Sicherung ${result.backup}`,
        'ok',
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ marginTop: 20 }}>
      <div className="panel-title">
        <h2>Bibliothek aufräumen</h2>
        {preview && (
          <span className="faint" style={{ fontSize: 12 }}>
            {preview.groups.length} Gruppen · {preview.duplicates} doppelte Dateien · {preview.titles.length} Titel
          </span>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {preview === null ? (
        <div className="faint">Lade …</div>
      ) : preview.groups.length === 0 && preview.titles.length === 0 && preview.duplicates === 0 ? (
        <div className="faint">Nichts zu tun: Jedes Model und jede Platte gibt es nur einmal.</div>
      ) : (
        <>
          <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
            Models desselben MakerWorld-Designs oder mit derselben Platte werden zu einem Model. Das
            älteste bleibt; Dateien, Drucke, Tags, Favoriten und Sammlungen ziehen mit um. Jede Platte
            bleibt nur einmal: Wurde sie nur neu geslict (gleiche Objekte in gleicher Größe), bleibt die
            am häufigsten gedruckte Datei. Aus Dateinamen gebildete Titel werden durch den Titel aus der
            3MF ersetzt, von Hand vergebene bleiben. Vorher wird die Datenbank gesichert.
          </div>

          {preview.groups.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Wird zusammengeführt aus</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.groups.map((group) => (
                    <tr key={group.designModelId}>
                      <td>
                        <Link to={`/model/${group.keep.id}`} style={{ color: 'var(--accent)', fontWeight: 500 }}>
                          {group.title}
                        </Link>
                        <div className="faint" style={{ fontSize: 11.5 }}>{REASONS[group.reason]}</div>
                      </td>
                      <td className="muted" style={{ fontSize: 12.5 }}>
                        {[group.keep, ...group.merge].map((model) => (
                          <div key={model.id}>
                            {model.title}
                            <span className="faint">
                              {' '}
                              · {model.files} {model.files === 1 ? 'Datei' : 'Dateien'}
                              {model.prints > 0 && ` · ${model.prints}× gedruckt`}
                            </span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {preview.titles.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Bisheriger Titel</th>
                    <th>Titel aus der 3MF</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.titles.map((fix) => (
                    <tr key={fix.id}>
                      <td className="muted">{fix.title}</td>
                      <td>{fix.newTitle}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <button className="btn btn-primary" onClick={run} disabled={busy}>
            <IconCheck size={15} />
            {busy ? 'Räume auf …' : 'Aufräumen'}
          </button>
        </>
      )}
    </div>
  );
}

export default function AdminPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [userData, inviteData] = await Promise.all([
      api.get<{ users: AdminUser[] }>('/api/admin/users'),
      api.get<{ invites: Invite[] }>('/api/admin/invites'),
    ]);
    setUsers(userData.users);
    setInvites(inviteData.invites);
  }, []);

  useEffect(() => {
    load().catch((err) => setError((err as Error).message));
  }, [load]);

  async function changeRole(target: AdminUser, role: 'admin' | 'user') {
    try {
      await api.patch(`/api/admin/users/${target.id}`, { role });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeUser(target: AdminUser) {
    if (!confirm(`Benutzer „${target.display_name}“ löschen? Hochgeladene Models bleiben erhalten.`)) return;
    try {
      await api.del(`/api/admin/users/${target.id}`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const openInvites = invites.filter((invite) => !invite.used_at);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Benutzer</h1>
          <div className="page-sub">Zugang gibt es nur über Einladungscodes</div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <IconPlus size={16} />
          Einladung erstellen
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-title">
          <h2>Konten</h2>
          <span className="faint" style={{ fontSize: 12 }}>{users.length}</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Benutzer</th>
                <th>Rolle</th>
                <th>Models</th>
                <th>Wünsche</th>
                <th>Seit</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <div className="avatar" style={{ width: 26, height: 26, fontSize: 11 }}>
                        {initials(row.display_name)}
                      </div>
                      <div>
                        <div style={{ fontWeight: 500 }}>{row.display_name}</div>
                        <div className="faint" style={{ fontSize: 11.5 }}>@{row.username}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select
                      value={row.role}
                      onChange={(e) => changeRole(row, e.target.value as 'admin' | 'user')}
                      style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                      disabled={row.id === user?.id}
                    >
                      <option value="user">Benutzer</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </td>
                  <td className="muted">{row.models}</td>
                  <td className="muted">{row.wishes}</td>
                  <td className="muted">{formatDate(row.created_at)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {row.id !== user?.id && (
                      <button className="btn btn-ghost btn-icon" onClick={() => removeUser(row)} aria-label="Löschen">
                        <IconTrash size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-title">
          <h2>Einladungen</h2>
          <span className="faint" style={{ fontSize: 12 }}>{openInvites.length} offen</span>
        </div>

        {invites.length === 0 ? (
          <div className="faint">Noch keine Einladungen erstellt.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Rolle</th>
                  <th>Notiz</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invites.map((invite) => (
                  <tr key={invite.code}>
                    <td className="mono">{invite.code}</td>
                    <td className="muted">{invite.role === 'admin' ? 'Administrator' : 'Benutzer'}</td>
                    <td className="muted">{invite.note || '–'}</td>
                    <td>
                      {invite.used_at ? (
                        <span className="status-pill status-printed">
                          eingelöst von {invite.used_by_username ?? '?'}
                        </span>
                      ) : invite.expires_at && new Date(`${invite.expires_at.replace(' ', 'T')}Z`) < new Date() ? (
                        <span className="status-pill status-rejected">abgelaufen</span>
                      ) : (
                        <span className="status-pill status-open">
                          offen{invite.expires_at ? ` bis ${formatDate(invite.expires_at)}` : ''}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {!invite.used_at && (
                        <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          <button
                            className="btn btn-ghost btn-icon"
                            onClick={() => navigator.clipboard.writeText(invite.code)}
                            aria-label="Code kopieren"
                          >
                            <IconCopy size={15} />
                          </button>
                          <button
                            className="btn btn-ghost btn-icon"
                            onClick={async () => {
                              await api.del(`/api/admin/invites/${invite.code}`);
                              load();
                            }}
                            aria-label="Einladung zurückziehen"
                          >
                            <IconTrash size={15} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <LibraryCleanup />

      {creating && (
        <InviteDialog
          onClose={() => setCreating(false)}
          onCreated={load}
        />
      )}
    </>
  );
}
