import { useCallback, useEffect, useState } from 'react';
import { API_ORIGIN, systemApi } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { lang, languages, setLang, t } = useI18n();

  const [diag, setDiag] = useState({ checking: false, apiOk: null, dbOk: null, dbTime: null });

  const runCheck = useCallback(async () => {
    setDiag({ checking: true, apiOk: null, dbOk: null, dbTime: null });
    try {
      await systemApi.health();
      try {
        const db = await systemApi.dbTest();
        setDiag({ checking: false, apiOk: true, dbOk: true, dbTime: db?.time || null });
      } catch {
        setDiag({ checking: false, apiOk: true, dbOk: false, dbTime: null });
      }
    } catch {
      setDiag({ checking: false, apiOk: false, dbOk: false, dbTime: null });
    }
  }, []);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('settings.title')}</h1>
          <p className="page-subtitle">{t('settings.subtitle')}</p>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 20, maxWidth: 680 }}>
        <section className="card">
          <h2 className="section-title">{t('settings.profile')}</h2>
          <div className="table-wrap">
            <table className="data-table">
              <tbody>
                <tr>
                  <td style={{ color: 'var(--ink-soft)', width: 160 }}>{t('settings.userId')}</td>
                  <td className="tabular">{user?.id ?? '—'}</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('settings.username')}</td>
                  <td style={{ fontWeight: 600 }}>{user?.username || '—'}</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('settings.email')}</td>
                  <td>{user?.email || '—'}</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('settings.role')}</td>
                  <td>
                    <span className={`badge ${user?.role === 'super_admin' ? 'badge-danger' : user?.role === 'admin' ? 'badge-accent' : 'badge-muted'}`}>
                      {t(`roles.${user?.role || 'user'}`)}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={logout}>
              {t('nav.signOut')}
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="section-title">{t('settings.language')}</h2>
          <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--ink-soft)' }}>
            {t('settings.languageDesc')}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {languages.map((l) => (
              <button
                key={l.code}
                type="button"
                className={`btn btn-sm ${lang === l.code ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setLang(l.code)}
              >
                {l.nativeName} ({l.name})
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="section-title">{t('settings.theme')}</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {[
              ['light', t('settings.themeLight')],
              ['dark', t('settings.themeDark')],
              ['system', t('settings.themeSystem')],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`btn btn-sm ${theme === val ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setTheme(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h2 className="section-title" style={{ margin: 0 }}>{t('settings.diagnostics')}</h2>
            <button type="button" className="btn btn-outline btn-sm" onClick={runCheck} disabled={diag.checking}>
              {diag.checking && <span className="spinner" />}
              <span>{t('settings.checkStatus')}</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--ink-soft)' }}>{t('settings.apiUrl')}</span>
              <code>{API_ORIGIN}</code>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--ink-soft)' }}>Express API (/health)</span>
              {diag.checking ? (
                <span className="badge badge-muted">{t('common.loading')}</span>
              ) : diag.apiOk ? (
                <span className="badge badge-ok">{t('settings.apiOnline')}</span>
              ) : (
                <span className="badge badge-danger">{t('settings.apiOffline')}</span>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--ink-soft)' }}>PostgreSQL (/db_test)</span>
              {diag.checking ? (
                <span className="badge badge-muted">{t('common.loading')}</span>
              ) : diag.dbOk ? (
                <span className="badge badge-ok">{t('settings.dbConnected')}</span>
              ) : (
                <span className="badge badge-danger">{t('settings.dbError')}</span>
              )}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

