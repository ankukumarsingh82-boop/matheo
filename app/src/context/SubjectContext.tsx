import { createContext, ReactNode, useCallback, useContext, useState } from 'react';

const STORAGE_KEY = 'vedora.activeSubjectSlug';

type SubjectContextValue = {
  activeSubjectSlug: string | null;
  setActiveSubjectSlug: (slug: string | null) => void;
};

const SubjectContext = createContext<SubjectContextValue>({
  activeSubjectSlug: null,
  setActiveSubjectSlug: () => {},
});

export function SubjectProvider({ children }: { children: ReactNode }) {
  const [activeSubjectSlug, setActiveSubjectSlugState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  });

  const setActiveSubjectSlug = useCallback((slug: string | null) => {
    setActiveSubjectSlugState(slug);
    try {
      if (slug) {
        localStorage.setItem(STORAGE_KEY, slug);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  return (
    <SubjectContext.Provider value={{ activeSubjectSlug, setActiveSubjectSlug }}>
      {children}
    </SubjectContext.Provider>
  );
}

export function useSubject() {
  return useContext(SubjectContext);
}
