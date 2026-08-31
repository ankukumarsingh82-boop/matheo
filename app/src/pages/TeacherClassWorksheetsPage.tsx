import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import ClassWorksheetPanel from '../components/teacher/ClassWorksheetPanel';
import TeacherErrorState, { classLoadErrorAction } from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchTeacherClass } from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

export default function TeacherClassWorksheetsPage() {
  const { classId = '' } = useParams();
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });

  if (classRoom.error) {
    return (
      <TeacherShell backLabel="All classes" backTo="/app/teacher" title="Worksheets">
        <TeacherErrorState
          error={classRoom.error}
          title="Class could not load"
          action={classLoadErrorAction(classRoom.error, () => void classRoom.refetch())}
        />
      </TeacherShell>
    );
  }

  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;

  return (
    <TeacherShell
      backLabel="Back to class"
      backTo={`/app/teacher/classes/${classId}`}
      title={identity?.className ?? 'Worksheets'}
    >
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Make and publish worksheet</h1>
            <p className="teacher-muted">
              Create, edit, and publish worksheets for {identity?.className ?? 'this class'}
              {identity?.subjectLabel ? ` · ${identity.subjectLabel}` : ''}.
            </p>
          </div>
          <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
            Back to class hub
          </Link>
        </div>
        <ClassWorksheetPanel
          classId={classId}
          gradeLevel={classRoom.data?.gradeLevel}
          subject={classRoom.data?.subject}
        />
      </div>
    </TeacherShell>
  );
}
