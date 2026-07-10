import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BarChart3, Bot, Calculator, ChevronLeft, ClipboardList, Library, LineChart } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ClassLayout } from '../../components/student/ClassLayout';
import { fetchStudentClassPortal, fetchStudentClasses } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';

type DashboardCard = {
  key: string;
  title: string;
  subtitle: string;
  icon: typeof ClipboardList;
  segment: string;
  meta?: ReactNode;
};

export default function ClassDashboardPage() {
  const navigate = useNavigate();
  const { classId = '' } = useParams();
  const classes = useQuery({ queryKey: ['student-classes'], queryFn: fetchStudentClasses });
  const portal = useQuery({
    queryKey: ['student-class-portal', classId],
    queryFn: () => fetchStudentClassPortal(classId),
    enabled: !!classId,
  });

  const summary = classes.data?.find((item) => item.id === classId);
  const classRoom = portal.data?.classRoom ?? summary;
  const pendingCount = summary?.pendingAssignmentCount ?? 0;
  const assignmentCount = portal.data?.assignments.length ?? summary?.assignmentCount ?? 0;

  const dashboardCards: DashboardCard[] = [
    {
      key: 'homework',
      title: 'Homework',
      subtitle: 'Assignments from your teacher appear here.',
      icon: ClipboardList,
      segment: 'homework',
      meta: (
        <div className="student-class-dashboard-card__meta">
          {assignmentCount ? `${assignmentCount} live` : 'Nothing live right now'}
          {pendingCount ? <Badge variant="chip">{pendingCount} to submit</Badge> : null}
        </div>
      ),
    },
    {
      key: 'results',
      title: 'Results',
      subtitle: 'Your profile and assignment reports for this class.',
      icon: LineChart,
      segment: 'results',
    },
    {
      key: 'corrector',
      title: 'AI Corrector',
      subtitle: 'Upload written work for AI review.',
      icon: Bot,
      segment: 'corrector',
    },
    {
      key: 'tests',
      title: 'Tests',
      subtitle: 'Practice papers and mock exams for this class.',
      icon: BarChart3,
      segment: 'mocks',
    },
    {
      key: 'solver',
      title: 'Solver',
      subtitle: 'Get unstuck on a question.',
      icon: Calculator,
      segment: 'solve',
    },
    {
      key: 'library',
      title: 'Library',
      subtitle: 'Notes, sheets, and references.',
      icon: Library,
      segment: 'notes',
    },
  ];

  if (!classRoom) {
    return (
      <ClassLayout>
        <div className="student-class-page">Loading class…</div>
      </ClassLayout>
    );
  }

  return (
    <ClassLayout>
      <div className="stitch-page stitch-dashboard-page student-class-page">
        <header className="stitch-page-header student-class-page__header">
          <button
            className="student-class-dashboard__classes-back"
            onClick={() => navigate('/app')}
            type="button"
          >
            <ChevronLeft size={18} />
            Classes
          </button>
          <div>
            <span className="student-class-hub__eyebrow">Class dashboard</span>
            <h1>{buildTeacherClassName(classRoom)}</h1>
            <p>
              {classRoom.subject}
              {' · '}
              Teacher: {classRoom.teacher.name}
            </p>
          </div>
        </header>

        <section className="student-class-dashboard-summary">
          {dashboardCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.key}
                className="stitch-feature-card student-class-dashboard-card"
                onClick={() => navigate(`/app/classes/${classId}/${card.segment}`)}
                type="button"
              >
                <div className="student-class-dashboard-card__icon">
                  <Icon size={22} />
                </div>
                <div className="student-class-dashboard-card__body">
                  <h3>{card.title}</h3>
                  <p>{card.subtitle}</p>
                  {card.meta}
                </div>
                <ArrowRight size={16} />
              </button>
            );
          })}
        </section>
      </div>
    </ClassLayout>
  );
}
