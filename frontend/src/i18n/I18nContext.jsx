import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { LANGUAGES, TRANSLATIONS } from './translations.js';

const LANG_KEY = 'readtrack.lang';

function detectInitialLang() {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved && TRANSLATIONS[saved]) return saved;
  const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return TRANSLATIONS[nav] ? nav : 'en';
}

function resolveKey(dict, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : null), dict);
}

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(detectInitialLang);

  const langInfo = useMemo(
    () => LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0],
    [lang]
  );

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = langInfo.code;
    document.documentElement.dir = langInfo.dir;
  }, [lang, langInfo]);

  const setLang = useCallback((next) => {
    if (TRANSLATIONS[next]) setLangState(next);
  }, []);

  const t = useCallback(
    (key, vars) => {
      const current = resolveKey(TRANSLATIONS[lang], key);
      const fallback = resolveKey(TRANSLATIONS.en, key);
      let str = current ?? fallback ?? key;
      if (vars && typeof str === 'string') {
        Object.entries(vars).forEach(([k, v]) => {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        });
      }
      return str;
    },
    [lang]
  );

  const formatNumber = useCallback(
    (n) => {
      try {
        return new Intl.NumberFormat(langInfo.locale).format(Number(n) || 0);
      } catch {
        return String(n ?? 0);
      }
    },
    [langInfo.locale]
  );

  const formatDate = useCallback(
    (value, opts = { year: 'numeric', month: 'short', day: 'numeric' }) => {
      if (!value) return '—';
      const d = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(d.getTime())) return String(value);
      try {
        return new Intl.DateTimeFormat(langInfo.locale, opts).format(d);
      } catch {
        return d.toLocaleDateString();
      }
    },
    [langInfo.locale]
  );

  const value = useMemo(
    () => ({
      lang,
      langInfo,
      languages: LANGUAGES,
      setLang,
      t,
      formatNumber,
      formatDate,
    }),
    [lang, langInfo, setLang, t, formatNumber, formatDate]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

