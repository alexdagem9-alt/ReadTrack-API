import { useEffect, useState } from 'react';
import { authApi } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import Modal from '../components/Modal.jsx';
import {
  AlertTriangleIcon,
  BellIcon,
  BookOpenIcon,
  CheckIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  GlobeIcon,
  LockIcon,
  LogOutIcon,
  MoonIcon,
  SlidersIcon,
  SunIcon,
  TrashIcon,
  UserIcon,
} from '../components/Icons.jsx';

const READER_PREVIEW_STYLES = {
  light: { background: '#ffffff', color: '#1a1d23' },
  sepia: { background: '#f5efe0', color: '#3b2f1e' },
  dark: { background: '#16191f', color: '#e5e7eb' },
};

function SaveIndicator({ state, t }) {
  if (state === 'idle') return null;
  return (
    <span className={`save-pill ${state === 'saving' ? 'saving' : ''}`} role="status">
      {state === 'saving' ? (
        <>
          <span className="spinner" />
          <span>{t('settings.saving')}</span>
        </>
      ) : (
        <>
          <CheckIcon size={14} />
          <span>{t('settings.saved')}</span>
        </>
      )}
    </span>
  );
}

export default function SettingsPage() {
  const { user, logout, updateSession } = useAuth();
  const { theme, setTheme } = useTheme();
  const { lang, languages, setLang, t, formatDate } = useI18n();
  const toast = useToast();

  const [section, setSection] = useState('profile');
  const [saveState, setSaveState] = useState('idle');

  // Profile form state
  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [emailConfirmPassword, setEmailConfirmPassword] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Reading preferences state (synced with backend + ReaderPage localStorage keys)
  const prefs = user?.preferences || {};
  const [dailyGoal, setDailyGoal] = useState(() => Number(prefs.daily_pages_goal) || 20);
  const [readerTheme, setReaderTheme] = useState(
    () => prefs.reader_theme || localStorage.getItem('readtrack.readerTheme') || 'light'
  );
  const [readerFontSize, setReaderFontSize] = useState(
    () => Number(prefs.reader_font_size || localStorage.getItem('readtrack.readerFontSize')) || 18
  );
  const [readerWidth, setReaderWidth] = useState(
    () => prefs.reader_width || localStorage.getItem('readtrack.readerWidth') || 'medium'
  );
  const [preferredFormat, setPreferredFormat] = useState(() => prefs.preferred_format || 'epub');

  // Notification preferences state
  const [notifications, setNotifications] = useState(() => ({
    daily_reminder: prefs.notifications?.daily_reminder ?? true,
    goal_milestones: prefs.notifications?.goal_milestones ?? true,
    weekly_summary: prefs.notifications?.weekly_summary ?? false,
  }));

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);

  // Privacy / Export / Delete account state
  const [exportBusy, setExportBusy] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Sync local state when fresh user profile loads
  useEffect(() => {
    if (!user) return;
    setUsername(user.username || '');
    setEmail(user.email || '');
    const p = user.preferences || {};
    if (p.daily_pages_goal) setDailyGoal(Number(p.daily_pages_goal));
    if (p.reader_theme) {
      setReaderTheme(p.reader_theme);
      localStorage.setItem('readtrack.readerTheme', p.reader_theme);
    }
    if (p.reader_font_size) {
      setReaderFontSize(Number(p.reader_font_size));
      localStorage.setItem('readtrack.readerFontSize', String(p.reader_font_size));
    }
    if (p.reader_width) {
      setReaderWidth(p.reader_width);
      localStorage.setItem('readtrack.readerWidth', p.reader_width);
    }
    if (p.preferred_format) setPreferredFormat(p.preferred_format);
    if (p.notifications) {
      setNotifications({
        daily_reminder: p.notifications.daily_reminder ?? true,
        goal_milestones: p.notifications.goal_milestones ?? true,
        weekly_summary: p.notifications.weekly_summary ?? false,
      });
    }
  }, [user]);

  const emailChanged = email.trim().toLowerCase() !== (user?.email || '').toLowerCase();

  function markSaved() {
    setSaveState('saved');
    setTimeout(() => setSaveState((s) => (s === 'saved' ? 'idle' : s)), 2400);
  }

  async function savePreferencesPatch(patch) {
    setSaveState('saving');
    try {
      const res = await authApi.updatePreferences(patch);
      updateSession({ ...user, preferences: res.preferences });
      markSaved();
    } catch (err) {
      setSaveState('idle');
      toast.error(formatApiError(err, t));
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setProfileError('');
    const cleanName = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 50) {
      setProfileError('Display name must be between 2 and 50 characters.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setProfileError('Please enter a valid email address.');
      return;
    }
    if (emailChanged && !emailConfirmPassword) {
      setProfileError(t('settings.emailPasswordHint'));
      return;
    }

    setProfileBusy(true);
    try {
      const res = await authApi.updateProfile({
        username: cleanName,
        email: cleanEmail,
        ...(emailChanged ? { current_password: emailConfirmPassword } : {}),
      });
      updateSession(res.user, res.token);
      setEmailConfirmPassword('');
      toast.success(t('settings.profileSaved'));
      markSaved();
    } catch (err) {
      setProfileError(formatApiError(err, t));
    } finally {
      setProfileBusy(false);
    }
  }

  function handleThemeChange(nextTheme) {
    setTheme(nextTheme);
    savePreferencesPatch({ theme: nextTheme });
  }

  function handleLangChange(nextLang) {
    setLang(nextLang);
    savePreferencesPatch({ language: nextLang });
  }

  function handleReaderThemeChange(next) {
    setReaderTheme(next);
    localStorage.setItem('readtrack.readerTheme', next);
    savePreferencesPatch({ reader_theme: next });
  }

  function handleReaderFontSizeChange(next) {
    const val = Math.min(32, Math.max(12, Number(next) || 18));
    setReaderFontSize(val);
    localStorage.setItem('readtrack.readerFontSize', String(val));
    savePreferencesPatch({ reader_font_size: val });
  }

  function handleReaderWidthChange(next) {
    setReaderWidth(next);
    localStorage.setItem('readtrack.readerWidth', next);
    savePreferencesPatch({ reader_width: next });
  }

  function handlePreferredFormatChange(next) {
    setPreferredFormat(next);
    savePreferencesPatch({ preferred_format: next });
  }

  function handleDailyGoalBlur() {
    const goal = Math.min(1000, Math.max(1, Number.parseInt(dailyGoal, 10) || 20));
    setDailyGoal(goal);
    savePreferencesPatch({ daily_pages_goal: goal });
  }

  function handleNotificationToggle(key) {
    const next = { ...notifications, [key]: !notifications[key] };
    setNotifications(next);
    savePreferencesPatch({ notifications: next });
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPasswordError('');

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError(t('settings.passwordTooShort'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('settings.passwordMismatch'));
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res?.token) {
        updateSession(user, res.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success(t('settings.passwordUpdated'));
      markSaved();
    } catch (err) {
      setPasswordError(formatApiError(err, t));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function handleLogoutAll() {
    setLogoutAllBusy(true);
    try {
      await authApi.logoutAll();
      toast.success(t('settings.signedOutAll'));
      logout();
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setLogoutAllBusy(false);
    }
  }

  async function handleExportData() {
    setExportBusy(true);
    try {
      const payload = await authApi.exportData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `readtrack-reading-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t('settings.exportDone'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setExportBusy(false);
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    setDeleteError('');

    setDeleteBusy(true);
    try {
      await authApi.deleteAccount();
      setShowDeleteModal(false);
      toast.info('Your account has been permanently deleted.');
      logout();
    } catch (err) {
      setDeleteError(formatApiError(err, t));
    } finally {
      setDeleteBusy(false);
    }
  }

  const navItems = [
    { id: 'profile', label: t('settings.navProfile'), icon: UserIcon },
    { id: 'appearance', label: t('settings.navAppearance'), icon: SunIcon },
    { id: 'reading', label: t('settings.navReading'), icon: BookOpenIcon },
    { id: 'notifications', label: t('settings.navNotifications'), icon: BellIcon },
    { id: 'security', label: t('settings.navSecurity'), icon: LockIcon },
    { id: 'privacy', label: t('settings.navPrivacy'), icon: DownloadIcon },
  ];

  const previewStyle = READER_PREVIEW_STYLES[readerTheme] || READER_PREVIEW_STYLES.light;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('settings.title')}</h1>
          <p className="page-subtitle">{t('settings.subtitle')}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SaveIndicator state={saveState} t={t} />
          <button type="button" className="btn btn-outline btn-sm" onClick={logout}>
            <LogOutIcon size={15} />
            <span>{t('nav.signOut')}</span>
          </button>
        </div>
      </div>

      <div className="settings-shell">
        <nav className="settings-nav" aria-label="Settings sections">
          {navItems.map(({ id, label, icon: IconComp }) => (
            <button
              key={id}
              type="button"
              className={`settings-nav-item ${section === id ? 'active' : ''}`}
              onClick={() => setSection(id)}
              aria-current={section === id ? 'page' : undefined}
            >
              <IconComp size={17} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="settings-panel" key={section}>
          {section === 'profile' && (
            <section className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h2 className="settings-card-title">{t('settings.profile')}</h2>
                  <p className="settings-card-desc">{t('settings.profileDesc')}</p>
                </div>
                <span className={`badge ${user?.role === 'super_admin' ? 'badge-danger' : user?.role === 'admin' ? 'badge-accent' : 'badge-muted'}`}>
                  {t(`roles.${user?.role || 'user'}`)}
                </span>
              </div>

              <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="field">
                  <label htmlFor="settings-username">{t('settings.username')}</label>
                  <input
                    id="settings-username"
                    className="input"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    minLength={2}
                    maxLength={50}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="settings-email">{t('settings.email')}</label>
                  <input
                    id="settings-email"
                    className="input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={255}
                    required
                  />
                </div>

                {emailChanged && (
                  <div className="field">
                    <label htmlFor="settings-email-pw">{t('settings.currentPassword')}</label>
                    <input
                      id="settings-email-pw"
                      className="input"
                      type="password"
                      value={emailConfirmPassword}
                      onChange={(e) => setEmailConfirmPassword(e.target.value)}
                      placeholder={t('settings.emailPasswordHint')}
                      required
                    />
                  </div>
                )}

                {user?.created_at && (
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                    {t('settings.memberSince')}: <strong style={{ color: 'var(--ink)' }}>{formatDate(user.created_at)}</strong>
                  </div>
                )}

                {profileError && <div className="error-banner">{profileError}</div>}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={profileBusy}>
                    {profileBusy && <span className="spinner" />}
                    <span>{t('settings.saveProfile')}</span>
                  </button>

                  <button type="button" className="btn btn-outline btn-sm" onClick={logout}>
                    <LogOutIcon size={15} />
                    <span>{t('nav.signOut')}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {section === 'appearance' && (
            <>
              <section className="settings-card">
                <div className="settings-card-header">
                  <div>
                    <h2 className="settings-card-title">{t('settings.theme')}</h2>
                    <p className="settings-card-desc">{t('settings.themeDesc')}</p>
                  </div>
                </div>

                <div className="theme-choice-grid">
                  {[
                    { id: 'light', label: t('settings.themeLight'), icon: SunIcon },
                    { id: 'dark', label: t('settings.themeDark'), icon: MoonIcon },
                    { id: 'system', label: t('settings.themeSystem'), icon: SlidersIcon },
                  ].map(({ id, label, icon: IconComp }) => (
                    <button
                      key={id}
                      type="button"
                      className={`theme-choice-card ${theme === id ? 'active' : ''}`}
                      onClick={() => handleThemeChange(id)}
                    >
                      <IconComp size={17} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-card-header">
                  <div>
                    <h2 className="settings-card-title">{t('settings.language')}</h2>
                    <p className="settings-card-desc">{t('settings.languageDesc')}</p>
                  </div>
                  <GlobeIcon size={18} />
                </div>

                <div className="theme-choice-grid">
                  {languages.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      className={`theme-choice-card ${lang === l.code ? 'active' : ''}`}
                      onClick={() => handleLangChange(l.code)}
                    >
                      <span>{l.nativeName}</span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-soft)', marginInlineStart: 'auto' }}>
                        {l.name}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {section === 'reading' && (
            <section className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h2 className="settings-card-title">{t('settings.readingTitle')}</h2>
                  <p className="settings-card-desc">{t('settings.readingDesc')}</p>
                </div>
              </div>

              <div className="field" style={{ marginBottom: 18 }}>
                <label htmlFor="settings-daily-goal">{t('settings.dailyGoal')}</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <input
                    id="settings-daily-goal"
                    className="input tabular"
                    type="number"
                    min={1}
                    max={1000}
                    value={dailyGoal}
                    onChange={(e) => setDailyGoal(e.target.value)}
                    onBlur={handleDailyGoalBlur}
                    style={{ maxWidth: 140 }}
                  />
                  <span style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                    {t('settings.dailyGoalHint')}
                  </span>
                </div>
              </div>

              <div className="settings-divider" />

              <div className="field" style={{ marginBottom: 18 }}>
                <label>{t('settings.readerTheme')}</label>
                <div className="theme-choice-grid">
                  {[
                    ['light', t('settings.themeLight')],
                    ['sepia', t('settings.readerSepia')],
                    ['dark', t('settings.themeDark')],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`theme-choice-card ${readerTheme === val ? 'active' : ''}`}
                      onClick={() => handleReaderThemeChange(val)}
                    >
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field" style={{ marginBottom: 18 }}>
                <label htmlFor="settings-font-size">
                  {t('settings.readerFontSize')} — <span className="tabular">{readerFontSize}px</span>
                </label>
                <input
                  id="settings-font-size"
                  type="range"
                  min={14}
                  max={28}
                  step={1}
                  value={readerFontSize}
                  onChange={(e) => handleReaderFontSizeChange(e.target.value)}
                  style={{ width: '100%', accentColor: 'var(--accent)' }}
                />
              </div>

              <div className="field" style={{ marginBottom: 18 }}>
                <label>{t('settings.readerWidth')}</label>
                <div className="theme-choice-grid">
                  {[
                    ['narrow', t('settings.widthNarrow')],
                    ['medium', t('settings.widthMedium')],
                    ['wide', t('settings.widthWide')],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`theme-choice-card ${readerWidth === val ? 'active' : ''}`}
                      onClick={() => handleReaderWidthChange(val)}
                    >
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label>{t('settings.preferredFormat')}</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {['epub', 'pdf'].map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`btn btn-sm ${preferredFormat === fmt ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => handlePreferredFormatChange(fmt)}
                    >
                      {fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="reader-preview-box serif"
                style={{
                  ...previewStyle,
                  fontSize: `${readerFontSize}px`,
                  lineHeight: 1.65,
                }}
              >
                {t('settings.readerPreview')}
              </div>
            </section>
          )}

          {section === 'notifications' && (
            <section className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h2 className="settings-card-title">{t('settings.notificationsTitle')}</h2>
                  <p className="settings-card-desc">{t('settings.notificationsDesc')}</p>
                </div>
              </div>

              <div>
                {[
                  {
                    key: 'daily_reminder',
                    title: t('settings.notifDaily'),
                    desc: t('settings.notifDailyDesc'),
                  },
                  {
                    key: 'goal_milestones',
                    title: t('settings.notifMilestones'),
                    desc: t('settings.notifMilestonesDesc'),
                  },
                  {
                    key: 'weekly_summary',
                    title: t('settings.notifWeekly'),
                    desc: t('settings.notifWeeklyDesc'),
                  },
                ].map((item) => (
                  <div className="settings-row" key={item.key}>
                    <div>
                      <div className="settings-row-title">{item.title}</div>
                      <div className="settings-row-desc">{item.desc}</div>
                    </div>
                    <label className="toggle-switch" aria-label={item.title}>
                      <input
                        type="checkbox"
                        checked={Boolean(notifications[item.key])}
                        onChange={() => handleNotificationToggle(item.key)}
                      />
                      <span className="toggle-track" />
                    </label>
                  </div>
                ))}
              </div>

              <p style={{ margin: '16px 0 0', fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                {t('settings.notifInfraNote')}
              </p>
            </section>
          )}

          {section === 'security' && (
            <>
              <section className="settings-card">
                <div className="settings-card-header">
                  <div>
                    <h2 className="settings-card-title">{t('settings.securityTitle')}</h2>
                    <p className="settings-card-desc">{t('settings.securityDesc')}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowPasswords((v) => !v)}
                    aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  >
                    {showPasswords ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                  </button>
                </div>

                <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="field">
                    <label htmlFor="settings-cur-pw">{t('settings.currentPassword')}</label>
                    <input
                      id="settings-cur-pw"
                      className="input"
                      type={showPasswords ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="settings-new-pw">{t('settings.newPassword')}</label>
                    <input
                      id="settings-new-pw"
                      className="input"
                      type={showPasswords ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      minLength={8}
                      maxLength={128}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="settings-confirm-pw">{t('settings.confirmNewPassword')}</label>
                    <input
                      id="settings-confirm-pw"
                      className="input"
                      type={showPasswords ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      minLength={8}
                      maxLength={128}
                      required
                    />
                  </div>

                  {passwordError && <div className="error-banner">{passwordError}</div>}

                  <div>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={passwordBusy}>
                      {passwordBusy && <span className="spinner" />}
                      <span>{t('settings.updatePassword')}</span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="settings-card">
                <div className="settings-card-header" style={{ marginBottom: 10 }}>
                  <div>
                    <h2 className="settings-card-title">{t('settings.sessionsTitle')}</h2>
                    <p className="settings-card-desc">{t('settings.sessionsDesc')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleLogoutAll}
                  disabled={logoutAllBusy}
                >
                  {logoutAllBusy && <span className="spinner" />}
                  <LogOutIcon size={15} />
                  <span>{t('settings.signOutAll')}</span>
                </button>
              </section>
            </>
          )}

          {section === 'privacy' && (
            <>
              <section className="settings-card">
                <div className="settings-card-header">
                  <div>
                    <h2 className="settings-card-title">{t('settings.exportTitle')}</h2>
                    <p className="settings-card-desc">{t('settings.exportDesc')}</p>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleExportData}
                  disabled={exportBusy}
                >
                  {exportBusy && <span className="spinner" />}
                  <DownloadIcon size={15} />
                  <span>{t('settings.exportButton')}</span>
                </button>
              </section>

              <section className="danger-card">
                <div className="settings-card-header" style={{ marginBottom: 12 }}>
                  <div>
                    <h2 className="settings-card-title" style={{ color: 'var(--danger)' }}>
                      {t('settings.dangerTitle')}
                    </h2>
                    <p className="settings-card-desc">{t('settings.dangerDesc')}</p>
                  </div>
                  <AlertTriangleIcon size={20} />
                </div>

                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    setDeleteError('');
                    setShowDeleteModal(true);
                  }}
                >
                  <TrashIcon size={15} />
                  <span>{t('settings.deleteAccountBtn')}</span>
                </button>
              </section>
            </>
          )}
        </div>
      </div>

      {showDeleteModal && (
        <Modal
          onClose={() => !deleteBusy && setShowDeleteModal(false)}
          title={t('settings.deleteConfirmTitle')}
        >
          <form onSubmit={handleDeleteAccount} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-soft)' }}>
              {t('settings.deleteConfirmDesc')}
            </p>

            {deleteError && <div className="error-banner">{deleteError}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleteBusy}
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-danger btn-sm" disabled={deleteBusy}>
                {deleteBusy && <span className="spinner" />}
                <span>{t('settings.deleteConfirmBtn')}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
