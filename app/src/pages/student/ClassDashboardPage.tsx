import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BarChart3, Bot, Calculator, ClipboardList, Library } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ClassLayout } from '../../components/student/ClassLayout';
import { fetchStudentClassPortal, fetchStudentClasses } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';

const dashboardTiles = [
  {
    key: 'solver',
    title: 'Solver',
    subtitle: 'Get unstuck on a question',
    icon: Calculator,
    segment: 'solve',
  },
  {
    key: 'library',
    title: 'Library',
    subtitle: 'Notes, sheets, and references',
    icon: Library,
    segment: 'notes',
  },
] as const;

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
          <button
            className="stitch-feature-card student-class-dashboard-card"
            onClick={() => navigate(`/app/classes/${classId}/homework`)}
            type="button"
          >
            <div className="student-class-dashboard-card__icon">
              <ClipboardList size={22} />
            </div>
            <div>
              <h3>Homework</h3>
              <p>Assignments from your teacher appear here.</p>
              <div className="student-class-dashboard-card__meta">
                {assignmentCount ? `${assignmentCount} live` : 'Nothing live right now'}
                {pendingCount ? <Badge variant="chip">{pendingCount} to submit</Badge> : null}
              </div>
            </div>
            <ArrowRight size={16} />
          </button>

          <button
            className="stitch-feature-card student-class-dashboard-card"
            onClick={() => navigate(`/app/classes/${classId}/results`)}
            type="button"
          >
            <div className="student-class-dashboard-card__icon">
              <BarChart3 size={22} />
            </div>
            <div>
              <h3>Results</h3>
              <p>Your profile and assignment reports for this class.</p>
            </div>
            <ArrowRight size={16} />
          </button>

          <button
            className="stitch-feature-card student-class-dashboard-card"
            onClick={() => navigate(`/app/classes/${classId}/corrector`)}
            type="button"
          >
            <div className="student-class-dashboard-card__icon">
              <Bot size={22} />
            </div>
            <div>
              <h3>AI Corrector</h3>
              <p>Upload written work for AI review.</p>
            </div>
            <ArrowRight size={16} />
          </button>
        </section>

        <section className="stitch-dashboard-grid">
          {dashboardTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.key}
                className="stitch-tool-card"
                onClick={() => navigate(`/app/classes/${classId}/${tile.segment}`)}
                type="button"
              >
                <div className="stitch-tool-card__icon">
                  <Icon size={20} />
                </div>
                <div className="stitch-tool-card__copy">
                  <strong>{tile.title}</strong>
                  <span>{tile.subtitle}</span>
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
