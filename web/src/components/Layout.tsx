import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import {
  CollectionsProvider,
  DRAG_MODEL_MIME,
  useCollections,
  type DraggedModel,
} from '../lib/collections';
import { initials, stateLabel } from '../lib/format';
import { ChangelogProvider } from '../lib/changelog';
import { LiveProvider, useLive } from '../lib/live';
import { ToastProvider, useToast } from '../lib/toast';
import {
  IconBrand,
  IconClose,
  IconFolder,
  IconHome,
  IconLibrary,
  IconLogout,
  IconMenu,
  IconPlus,
  IconPrinter,
  IconSettings,
  IconStats,
  IconUsers,
  IconWish,
} from './Icons';
import SourceLinks from './SourceLinks';
import { VersionLine } from './VersionBadge';

function PrinterBadge() {
  const { printers, statuses } = useLive();
  const printing = printers.filter((p) => statuses[p.id]?.state === 'RUNNING').length;
  if (!printing) return null;
  return <span className="nav-badge">{printing}</span>;
}

function readDraggedModel(event: React.DragEvent): DraggedModel | null {
  try {
    const raw = event.dataTransfer.getData(DRAG_MODEL_MIME) || event.dataTransfer.getData('text/plain');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraggedModel;
    return typeof parsed?.id === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { collections, createCollection, deleteCollection, assignModel, removeModel } = useCollections();

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [dropTarget, setDropTarget] = useState<number | 'library' | null>(null);

  const params = new URLSearchParams(location.search);
  const activeCollectionId = location.pathname === '/bibliothek' ? Number(params.get('sammlung') || 0) : 0;

  const link = ({ isActive }: { isActive: boolean }) => `nav-item${isActive ? ' active' : ''}`;

  async function submitNew(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      const col = await createCollection(trimmed);
      setNewName('');
      setAdding(false);
      toast(`Sammlung „${col.name}“ angelegt`);
      navigate(`/bibliothek?sammlung=${col.id}`);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleDropOnCollection(event: React.DragEvent, targetId: number, targetName: string) {
    event.preventDefault();
    setDropTarget(null);
    const dragged = readDraggedModel(event);
    if (!dragged) return;
    if (dragged.fromCollectionId === targetId) return;
    try {
      const { moved } = await assignModel(targetId, dragged.id, dragged.fromCollectionId);
      toast(
        moved
          ? `„${dragged.title}“ nach „${targetName}“ verschoben`
          : `„${dragged.title}“ zu „${targetName}“ hinzugefügt`,
      );
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function handleDropOnLibrary(event: React.DragEvent) {
    event.preventDefault();
    setDropTarget(null);
    const dragged = readDraggedModel(event);
    if (!dragged || !dragged.fromCollectionId) return;
    try {
      await removeModel(dragged.fromCollectionId, dragged.id);
      toast(`„${dragged.title}“ aus der Sammlung entfernt`);
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function handleDeleteCollection(event: React.MouseEvent, id: number, name: string) {
    event.preventDefault();
    event.stopPropagation();
    if (!confirm(`Sammlung „${name}“ löschen? Die Modelle bleiben in der Bibliothek erhalten.`)) return;
    try {
      await deleteCollection(id);
      if (activeCollectionId === id) navigate('/bibliothek');
      toast(`Sammlung „${name}“ gelöscht`);
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const allowDrop = (event: React.DragEvent) => {
    if (event.dataTransfer.types.includes(DRAG_MODEL_MIME) || event.dataTransfer.types.includes('text/plain')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  };

  return (
    <aside className="sidebar">
      <NavLink to="/" className="brand">
        <IconBrand size={26} />
        <div className="brand-name">BambuGarden</div>
      </NavLink>

      <nav className="nav">
        <NavLink to="/" end className={link} style={{ marginTop: 12 }}>
          <IconHome size={17} />
          <span>Start</span>
        </NavLink>

        <div className="nav-label">Bibliothek</div>
        <NavLink
          to="/bibliothek"
          className={() =>
            `nav-item${location.pathname === '/bibliothek' && !activeCollectionId ? ' active' : ''}${
              dropTarget === 'library' ? ' drop-target' : ''
            }`
          }
          onDragOver={(e) => {
            allowDrop(e);
            if (dropTarget !== 'library') setDropTarget('library');
          }}
          onDragLeave={() => setDropTarget((t) => (t === 'library' ? null : t))}
          onDrop={handleDropOnLibrary}
        >
          <IconLibrary size={17} />
          <span>Alle Modelle</span>
        </NavLink>
        <NavLink to="/wunschliste" className={link}>
          <IconWish size={17} />
          <span>Wunschliste</span>
        </NavLink>

        <div className="nav-label nav-label-row">
          <span>Sammlungen</span>
          <button
            type="button"
            className="nav-label-btn"
            onClick={() => setAdding((v) => !v)}
            title="Neue Sammlung anlegen"
            aria-label="Neue Sammlung anlegen"
          >
            <IconPlus size={13} />
          </button>
        </div>

        {adding && (
          <form className="collection-new" onSubmit={submitNew}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setAdding(false);
                  setNewName('');
                }
              }}
              placeholder="Name der Sammlung …"
              autoFocus
              maxLength={60}
              disabled={creating}
            />
          </form>
        )}

        {collections.length === 0 && !adding ? (
          <div className="collection-hint">Per + anlegen &amp; Modelle hierher ziehen</div>
        ) : (
          collections.map((col) => (
            <NavLink
              key={col.id}
              to={`/bibliothek?sammlung=${col.id}`}
              className={() =>
                `nav-item collection-item${activeCollectionId === col.id ? ' active' : ''}${
                  dropTarget === col.id ? ' drop-target' : ''
                }`
              }
              onDragOver={(e) => {
                allowDrop(e);
                if (dropTarget !== col.id) setDropTarget(col.id);
              }}
              onDragLeave={() => setDropTarget((t) => (t === col.id ? null : t))}
              onDrop={(e) => handleDropOnCollection(e, col.id, col.name)}
            >
              <span style={{ color: col.color, display: 'inline-flex' }}>
                <IconFolder size={16} />
              </span>
              <span className="collection-name">{col.name}</span>
              <span className="nav-badge">{col.count}</span>
              <button
                type="button"
                className="collection-del"
                onClick={(e) => handleDeleteCollection(e, col.id, col.name)}
                title={`Sammlung „${col.name}“ löschen`}
                aria-label={`Sammlung „${col.name}“ löschen`}
              >
                <IconClose size={12} />
              </button>
            </NavLink>
          ))
        )}

        <div className="nav-label">Werkstatt</div>
        <NavLink to="/drucker" className={link}>
          <IconPrinter size={17} />
          <span>Drucker</span>
          <PrinterBadge />
        </NavLink>
        <NavLink to="/statistik" className={link}>
          <IconStats size={17} />
          <span>Statistik</span>
        </NavLink>

        {user?.role === 'admin' && (
          <>
            <div className="nav-label">Verwaltung</div>
            <NavLink to="/verwaltung" className={link}>
              <IconUsers size={17} />
              <span>Benutzer</span>
            </NavLink>
          </>
        )}
      </nav>

      <div className="sidebar-foot">
        <NavLink to="/einstellungen" className="user-chip">
          <div className="avatar">{initials(user?.display_name ?? '?')}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user?.display_name}
            </div>
            <div className="faint" style={{ fontSize: 11 }}>
              {user?.role === 'admin' ? 'Administrator' : 'Benutzer'}
            </div>
          </div>
          <IconSettings size={15} className="faint" />
        </NavLink>
        <button
          className="btn btn-ghost btn-sm"
          style={{ width: '100%', marginTop: 4, justifyContent: 'flex-start' }}
          onClick={() => logout().then(() => navigate('/'))}
        >
          <IconLogout size={15} />
          <span>Abmelden</span>
        </button>
        <VersionLine />
      </div>
    </aside>
  );
}

function ActivePrintTicker() {
  const { printers, statuses } = useLive();
  const active = printers
    .map((printer) => ({ printer, status: statuses[printer.id] }))
    .find(({ status }) => status && ['RUNNING', 'PAUSE'].includes(status.state));

  if (!active?.status) return null;
  const { printer, status } = active;

  return (
    <NavLink to="/drucker" className="row print-ticker" style={{ gap: 10, fontSize: 12.5 }}>
      <span className={`status-dot ${status.state === 'PAUSE' ? 'pause' : 'running'}`} />
      <strong className="ticker-printer" style={{ fontWeight: 600 }}>
        {printer.name}
      </strong>
      <span className="muted">
        {stateLabel(status.state)} · {status.progress}%
      </span>
      <span className="faint ticker-file">{status.taskName}</span>
    </NavLink>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  // Auf schmalen Geräten liegt die Seitenleiste als Schublade über dem Inhalt.
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  // Nach jedem Seitenwechsel wieder zu — sonst verdeckt sie das Ziel.
  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);

  return (
    <LiveProvider>
      <ToastProvider>
        <CollectionsProvider>
          <ChangelogProvider>
          <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
            <Sidebar />
            <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />

            <div className="main">
              <header className="topbar">
                <button
                  className="btn btn-ghost btn-icon nav-toggle"
                  onClick={() => setMenuOpen(true)}
                  aria-label="Menü öffnen"
                  aria-expanded={menuOpen}
                >
                  <IconMenu size={18} />
                </button>
                <NavLink to="/" className="topbar-brand">
                  BambuGarden
                </NavLink>
                <ActivePrintTicker />
                <SourceLinks />
              </header>
              <main className="content">{children}</main>
            </div>
          </div>
          </ChangelogProvider>
        </CollectionsProvider>
      </ToastProvider>
    </LiveProvider>
  );
}
