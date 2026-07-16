import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Layers } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchSubjects } from '@/lib/queries';
import { useSubject } from '@/context/SubjectContext';
import { cn } from '@/lib/utils';

export function SubjectSwitcher() {
  const { activeSubjectSlug, setActiveSubjectSlug } = useSubject();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const subjects = useQuery({ queryKey: ['subjects'], queryFn: fetchSubjects });
  const list = subjects.data ?? [];

  // Close popover on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (list.length === 0) return null;

  const active = list.find((subject) => subject.slug === activeSubjectSlug) ?? list[0];

  const selectSubject = (slug: string) => {
    setActiveSubjectSlug(slug);
    navigate(`/app/subject/${slug}`);
    setOpen(false);
  };

  return (
    <div className="subject-switcher" ref={ref}>
      <button
        className="subject-switcher__trigger"
        onClick={() => setOpen((o) => !o)}
        type="button"
        aria-expanded={open}
        aria-label="Switch subject"
      >
        <span
          className="subject-switcher__dot"
          style={{ background: active.color }}
        />
        <span className="subject-switcher__name">{active.name}</span>
        <ChevronDown size={14} className={cn('subject-switcher__chevron', open && 'subject-switcher__chevron--open')} />
      </button>

      {open && (
        <div className="subject-switcher__popover">
          <div className="subject-switcher__popover-head">
            <Layers size={13} />
            <span>Switch subject</span>
          </div>
          {list.map((subject) => {
            return (
              <button
                key={subject.id}
                className={cn(
                  'subject-switcher__item',
                  subject.id === active.id && 'subject-switcher__item--active',
                )}
                onClick={() => selectSubject(subject.slug)}
                type="button"
              >
                <span
                  className="subject-switcher__dot"
                  style={{ background: subject.color }}
                />
                <span className="subject-switcher__item-name">
                  {subject.name}
                  <span className="subject-switcher__item-class">
                    {subject.available ? `${subject.chapterCount} chapters` : 'Coming soon'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
