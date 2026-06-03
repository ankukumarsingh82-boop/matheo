import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { translations, TranslationKey } from './translations';

export type Lang = 'en' | 'hi';

type I18nContext = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
};

const Ctx = createContext<I18nContext | null>(null);
const STORAGE_KEY = 'mathema.lang';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'hi') return saved;
    const nav = navigator.language.toLowerCase();
    if (nav.startsWith('hi')) return 'hi';
    return 'en';
  });

  const setLang = (l: Lang) => {
    const prev = lang;
    setLangState(l);
    localStorage.setItem(STORAGE_KEY, l);
    document.documentElement.lang = l;
    // 언어 변경 시 백엔드에서 가져온 콘텐츠(문제/AI코치/유닛명 등)도 새 언어로 다시 받아와야 하므로
    // 모든 쿼리 캐시를 무효화하고 재요청. 가장 단순·확실한 방법은 브라우저 새로고침.
    if (prev !== l) {
      // setTimeout으로 setState 반영 후 reload
      setTimeout(() => window.location.reload(), 50);
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (key: TranslationKey, params?: Record<string, string | number>): string => {
    const dict = translations[lang] as Record<string, string>;
    const en = translations.en as Record<string, string>;
    let str = dict[key] ?? en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return str;
  };

  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export function useT() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('I18nProvider not mounted');
  return ctx;
}
