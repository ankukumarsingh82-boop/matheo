import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import ClassJoinCodePanel from '../components/teacher/ClassJoinCodePanel';
import ClassStudentAnalyticsList from '../components/teacher/ClassStudentAnalyticsList';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchTeacherClass } from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

export default function TeacherClassStudentsPage() {
  const { classId = '' } = useParams();
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });

  if (classRoom.error) {
    return (
      <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Students">
        <TeacherErrorState
          error={classRoom.error}
          title="Class could not load"
          action={{ label: 'Try again', onClick: () => void classRoom.refetch() }}
        />
      </TeacherShell>
    );
  }

  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;

  return (
    <TeacherShell
      backLabel="Back to class"
      backTo={`/app/teacher/classes/${classId}`}
      title={identity?.className ?? 'Students'}
    >
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Student Analytics</h1>
            <p className="teacher-muted">Students enrolled in {identity?.className ?? 'this class'}.</p>
          </div>
          <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
            Back to class hub
          </Link>
        </div>
        <ClassJoinCodePanel
          classId={classId}
          joinCode={classRoom.data?.joinCode}
          joinCodeEnabled={classRoom.data?.joinCodeEnabled}
          compact
        />
        <ClassStudentAnalyticsList classId={classId} />
      </div>
    </TeacherShell>
  );
}
