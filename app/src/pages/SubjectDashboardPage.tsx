import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { AppScaffold, AppTopBar } from '../components/main/AppScaffold';
import { LearnScreen } from '../components/main/LearnScreen';
import { SubjectComingSoon } from '../components/main/SubjectAvailabilityGate';
import { TabBar } from '../components/main/TabBar';
import { useSubject } from '../context/SubjectContext';
import { fetchMe, fetchSubjects } from '../lib/queries';
import { getInitials } from '../lib/user-name';

export default function SubjectDashboardPage() {
  const { subjectSlug } = useParams<{ subjectSlug: string }>();
  const navigate = useNavigate();
  const { setActiveSubjectSlug } = useSubject();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: fetchSubjects });
  const subject = subjects.data?.find((item) => item.slug === subjectSlug);
  const initials = getInitials(me.data?.name);

  useEffect(() => {
    if (subject) setActiveSubjectSlug(subject.slug);
  }, [setActiveSubjectSlug, subject]);

  if (subjects.isLoading) {
    return (
      <AppScaffold footer={<TabBar profileInitials={initials} />}>
        <AppTopBar name={me.data?.name} />
        <div className="subject-dash-loading">Loading subject...</div>
      </AppScaffold>
    );
  }

  if (subjects.isError || !subject) {
    return (
      <AppScaffold footer={<TabBar profileInitials={initials} />}>
        <AppTopBar name={me.data?.name} />
        <div className="subject-dash-error">
          <p>This subject could not be found.</p>
          <button onClick={() => navigate('/app')} type="button">Back home</button>
        </div>
      </AppScaffold>
    );
  }

  return subject.available ? <LearnScreen subject={subject} /> : <SubjectComingSoon subject={subject} />;
}
