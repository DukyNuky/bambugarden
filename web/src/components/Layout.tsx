import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { initials, stateLabel } from '../lib/format';
import { LiveProvider, useLive } from '../lib/live';
import {
  IconLibrary,
  IconLogout,
  IconPrinter,
  IconSettings,
  IconStats,
  IconUsers,
  IconWish,
} from './Icons';
import { VersionLine } from './VersionBadge';

function PrinterBadge() {
  const { printers, statuses } = useLive();
  const printing = printers.filter((p) => statuses[p.id]?.state === 'RUNNING').length;
  if (!printing) return null;
  return <span className="nav-badge">{printing}</span>;
}

function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const link = ({ isActive }: { isActive: boolean }) => `nav-item${isActive ? ' active' : ''}`;

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round">
            <path d="M12 3l9 5v8l-9 5-9-5V8z" />
            <path d="M3 8l9 5 9-5M12 13v10" />
          </svg>
        </div>
        <div className="brand-name">BambuGarden</div>
      </div>

      <nav className="nav">
        <div className="nav-label">Sammlung</div>
        <NavLink to="/bibliothek" className={link}>
          <IconLibrary size={17} />
          <span>Bibliothek</span>
        </NavLink>
        <NavLink to="/wunschliste" className={link}>
          <IconWish size={17} />
          <span>Wunschliste</span>
        </NavLink>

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
    <NavLink to="/drucker" className="row" style={{ gap: 10, fontSize: 12.5 }}>
      <span className={`status-dot ${status.state === 'PAUSE' ? 'pause' : 'running'}`} />
      <strong style={{ fontWeight: 600 }}>{printer.name}</strong>
      <span className="muted">
        {stateLabel(status.state)} · {status.progress}%
      </span>
      <span className="faint" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {status.taskName}
      </span>
    </NavLink>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <LiveProvider>
      <div className="shell">
        <Sidebar />
        <div className="main">
          <header className="topbar">
            <ActivePrintTicker />
          </header>
          <main className="content">{children}</main>
        </div>
      </div>
    </LiveProvider>
  );
}
