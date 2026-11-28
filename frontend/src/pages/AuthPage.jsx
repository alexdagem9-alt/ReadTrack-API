import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { BookmarkIcon, CheckIcon, EyeIcon, EyeOffIcon, GlobeIcon, MoonIcon, SunIcon } from '../components/Icons.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPage({ mode = 'login' }) {
  const isRegister = mode === 'register';
  const navigate = useNavigate();
  const toast = useToast();
  const { login, register, sessionExpired } = useAuth();
  const { lang, languages, setLang, t } = useI18n();
  const { theme, setTheme } = useTheme();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const toggleTheme = () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    setTheme(isDark ? 'light' : 'dark');
  };

  async function handleSubmit(e) {
    e.preventDefault();
    const next = {};

    if (isRegister && !username.trim()) next.username = t('auth.usernameRequired');
    if (!EMAIL_RE.test(email.trim())) next.email = t('auth.emailInvalid');
    if (!password) {
      next.password = t('auth.passwordRequired');
    } else if (isRegister && password.length < 8) {
      next.password = t('auth.passwordMin');
    }
    if (isRegister && confirmPassword !== password) {
      next.confirmPassword = t('auth.passwordMismatch');
    }

    setErrors(next);
    setFormError('');
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      if (isRegister) {
        await register({ username: username.trim(), email: email.trim(), password });
        try {
          await login({ email: email.trim(), password }, true);
          toast.success(t('auth.accountCreated'));
          navigate('/', { replace: true });
        } catch {
          toast.success(t('auth.accountCreatedManual'));
          navigate('/login', { replace: true });
        }
      } else {
        await login({ email: email.trim(), password }, remember);
        navigate('/', { replace: true });
      }
    } catch (err) {
      setFormError(formatApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="brand-mark">
              <BookmarkIcon size={17} />
            </div>
            <span className="brand-name">{t('brand')}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <GlobeIcon size={15} />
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
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={toggleTheme}
              aria-label={t('settings.theme')}
            >
              {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            </button>
          </div>
        </div>

        <h1 style={{ margin: '0 0 6px', fontSize: '1.5rem', fontFamily: 'var(--font-serif)' }}>
          {isRegister ? t('auth.registerTitle') : t('auth.welcomeBack')}
        </h1>
        <p style={{ margin: '0 0 20px', color: 'var(--ink-soft)', fontSize: '0.92rem' }}>
          {isRegister ? t('auth.registerSubtitle') : t('auth.signInSubtitle')}
        </p>

        {!isRegister && sessionExpired && !formError && (
          <div className="alert alert-info" role="status">{t('auth.sessionExpired')}</div>
        )}
        {formError && (
          <div className="alert alert-danger" role="alert">{formError}</div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <div className="field">
              <label className="field-label" htmlFor="auth-user">{t('auth.username')}</label>
              <input
                id="auth-user"
                className={`input ${errors.username ? 'input-error' : ''}`}
                placeholder={t('auth.usernamePlaceholder')}
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              {errors.username && <div className="field-error">{errors.username}</div>}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="auth-email">{t('auth.email')}</label>
            <input
              id="auth-email"
              type="email"
              className={`input ${errors.email ? 'input-error' : ''}`}
              placeholder={t('auth.emailPlaceholder')}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {errors.email && <div className="field-error">{errors.email}</div>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="auth-pass">{t('auth.password')}</label>
            <div className="password-wrap">
              <input
                id="auth-pass"
                type={showPass ? 'text' : 'password'}
                className={`input ${errors.password ? 'input-error' : ''}`}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ paddingInlineEnd: 40 }}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPass((v) => !v)}
                aria-label="Toggle password visibility"
              >
                {showPass ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
              </button>
            </div>
            {isRegister && (
              <div
                className="field-hint"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  color: password.length >= 8 ? 'var(--ok)' : 'var(--ink-soft)',
                }}
              >
                {password.length >= 8 && <CheckIcon size={13} />}
                <span>{t('auth.passwordMin')}</span>
              </div>
            )}
            {errors.password && <div className="field-error">{errors.password}</div>}
          </div>

          {isRegister && (
            <div className="field">
              <label className="field-label" htmlFor="auth-confirm">{t('auth.confirmPassword')}</label>
              <input
                id="auth-confirm"
                type={showPass ? 'text' : 'password'}
                className={`input ${errors.confirmPassword ? 'input-error' : ''}`}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              {errors.confirmPassword && <div className="field-error">{errors.confirmPassword}</div>}
            </div>
          )}

          {!isRegister && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', marginBottom: 16 }}>
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>{t('auth.rememberMe')}</span>
            </label>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy && <span className="spinner" />}
            <span>{isRegister ? t('auth.createAccount') : t('auth.signIn')}</span>
          </button>
        </form>

        <p style={{ margin: '18px 0 0', textAlign: 'center', fontSize: '0.88rem', color: 'var(--ink-soft)' }}>
          {isRegister ? t('auth.switchToLoginPrompt') : t('auth.switchToRegisterPrompt')}{' '}
          <Link
            to={isRegister ? '/login' : '/register'}
            style={{ color: 'var(--accent)', fontWeight: 600 }}
          >
            {isRegister ? t('auth.switchToLoginLink') : t('auth.switchToRegisterLink')}
          </Link>
        </p>
      </div>
    </div>
  );
}

