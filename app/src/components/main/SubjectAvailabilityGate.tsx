import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSubject } from '../../context/SubjectContext';
import { fetchMe, fetchSubjects, type CurriculumSubject } from '../../lib/queries';
import { getInitials } from '../../lib/user-name';
import { AppScaffold, AppTopBar } from './AppScaffold';
import { SubjectSwitcher } from './SubjectSwitcher';
import { TabBar } from './TabBar';

export function SubjectComingSoon({ subject }: { subject: CurriculumSubject }) {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const initials = getInitials(me.data?.name);

  return (
    <AppScaffold footer={<TabBar profileInitials={initials} />}>
      <AppTopBar name={me.data?.name} />
      <div className="stitch-page subject-coming-page">
        <div className="subject-mobile-switcher">
          <SubjectSwitcher />
        </div>
        <button className="subject-dash-back" onClick={() => navigate('/app')} type="button">
          <ArrowLeft size={15} />
          All subjects
        </button>

        <section className="subject-coming" style={{ '--subject-color': subject.color } as React.CSSProperties}>
          <span className="subject-coming__mark" aria-hidden="true">
            <BookOpen size={24} />
          </span>
          <span className="subject-coming__eyebrow">{subject.name}</span>
          <h1>Coming soon</h1>
          <p>
            There are no {subject.name.toLowerCase()} chapters available yet. This page will populate
            automatically when chapter content is added.
          </p>
        </section>
      </div>
    </AppScaffold>
  );
}

export function SubjectAvailabilityGate({ children }: { children: ReactNode }) {
  const { activeSubjectSlug } = useSubject();
  const subjects = useQuery({
    queryKey: ['subjects'],
    queryFn: fetchSubjects,
    enabled: !!activeSubjectSlug,
  });
  const subject = subjects.data?.find((item) => item.slug === activeSubjectSlug);

  if (activeSubjectSlug && subjects.isLoading) {
    return <div className="subject-dash-loading">Loading subject...</div>;
  }

  if (subject && !subject.available) return <SubjectComingSoon subject={subject} />;
  return children;
}
