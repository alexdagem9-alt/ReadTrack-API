import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import {
  BookIcon,
  BookmarkIcon,
  CompassIcon,
  GlobeIcon,
  HistoryIcon,
  HomeIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  ServerIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
} from './Icons.jsx';

function NavLinks({ onNavigate }) {
  const { t } = useI18n();
  const { isAdmin, isSuperAdmin } = useAuth();

  const items = [
    { to: '/', label: t('nav.dashboard'), icon: HomeIcon, end: true },
    { to: '/discover', label: t('nav.discover'), icon: CompassIcon },
    { to: '/books', label: t('nav.library'), icon: BookIcon },
    { to: '/progress', label: t('nav.history'), icon: HistoryIcon },
    { to: '/settings', label: t('nav.settings'), icon: SettingsIcon },
  ];

  return (
    <>
      <nav className="nav-list" aria-label="Main">
        {items.map(({ to, label, icon: IconComp, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <IconComp size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {isAdmin && (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-soft)', padding: '0 12px 6px' }}>
            RBAC
          </div>
          <nav className="nav-list" aria-label="Administration">
            <NavLink
              to="/admin"
              onClick={onNavigate}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <ShieldIcon size={18} />
              <span>{t('nav.adminPortal')}</span>
            </NavLink>
            {isSuperAdmin && (
              <NavLink
                to="/super-admin"
                onClick={onNavigate}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <ServerIcon size={18} />
                <span>{t('nav.superAdminPortal')}</span>
              </NavLink>
            )}
          </nav>
        </div>
      )}
    </>
  );
}

function SidebarContent({ onNavigate }) {
  const { user, role, logout } = useAuth();
  const { t } = useI18n();
  const display = (user?.username || user?.email || 'Reader').trim() || 'Reader';

  const roleBadgeClass =
    role === 'super_admin' ? 'badge-danger' : role === 'admin' ? 'badge-accent' : 'badge-muted';

  return (
    <>
      <div className="brand-row">
        <div className="brand-mark">
          <BookmarkIcon size={17} />
        </div>
        <span className="brand-name">{t('brand')}</span>
      </div>

      <NavLinks onNavigate={onNavigate} />

      <div className="sidebar-footer">
        <div className="user-pill">
          <div className="avatar">{display[0].toUpperCase()}</div>
          <div className="user-meta">
            <div className="user-name">{display}</div>
            <div style={{ marginTop: 2 }}>
              <span className={`badge ${roleBadgeClass}`} style={{ padding: '1px 7px', fontSize: '0.7rem' }}>
                {t(`roles.${role}`)}
              </span>
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-outline btn-sm btn-block" onClick={logout}>
          <LogOutIcon size={15} />
          <span>{t('nav.signOut')}</span>
        </button>
      </div>
    </>
  );
}

export default function Layout({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { lang, languages, setLang, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const { role } = useAuth();

  const toggleTheme = () => {
    const currentDark = document.documentElement.dataset.theme === 'dark';
    setTheme(currentDark ? 'light' : 'dark');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <SidebarContent />
      </aside>

      {drawerOpen && (
        <div
          className="drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="drawer-panel">
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-ghost mobile-only"
              onClick={() => setDrawerOpen(true)}
              aria-label={t('nav.menu')}
            >
              <MenuIcon size={20} />
            </button>
            <span className="mobile-only brand-name" style={{ fontSize: '1.05rem' }}>
              {t('brand')}
            </span>
          </div>

          <div className="topbar-right">
            <span className={`badge ${role === 'super_admin' ? 'badge-danger' : role === 'admin' ? 'badge-accent' : 'badge-muted'}`}>
              {t(`roles.${role}`)}
            </span>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <GlobeIcon size={16} />
              <select
                className="lang-select"
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                aria-label={t('settings.language')}
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={toggleTheme}
              aria-label={t('settings.theme')}
              title={t('settings.theme')}
            >
              {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            </button>
          </div>
        </header>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
