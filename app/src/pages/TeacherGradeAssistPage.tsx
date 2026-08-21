import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import TeacherErrorState, { classLoadErrorAction } from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { GradeAssistWizard } from '../components/teacher/grade-assist/GradeAssistWizard';
import { fetchGradeAssistHealth } from '../lib/corrector/grade-assist-stream';
import { fetchTeacherClass } from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

export default function TeacherGradeAssistPage() {
  const { classId = '' } = useParams();
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });
  const correctorHealth = useQuery({
    queryKey: ['grade-assist-health', classId],
    queryFn: () => fetchGradeAssistHealth(classId),
    enabled: !!classId,
    retry: 1,
  });

  if (classRoom.error) {
    return (
      <TeacherShell backLabel="All classes" backTo="/app/teacher" title="Grade Assist">
        <TeacherErrorState
          action={classLoadErrorAction(classRoom.error, () => void classRoom.refetch())}
          error={classRoom.error}
          title="Class could not load"
        />
      </TeacherShell>
    );
  }

  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;
  const correctorReady = correctorHealth.isSuccess && !correctorHealth.isError;

  return (
    <TeacherShell
      backLabel={identity?.className ?? 'Class'}
      backTo={`/app/teacher/classes/${classId}`}
      title="Grade Assist"
    >
      <div className="teacher-stack teacher-page-stack">
        <section className="teacher-panel teacher-stack">
          <h1>Grade Assist</h1>
          <p className="teacher-muted">
            Upload a question paper, confirm marks, then grade answer sheets with AI — all inside Vedora.
          </p>
        </section>
        <GradeAssistWizard classId={classId} correctorReady={correctorReady} />
      </div>
    </TeacherShell>
  );
}
