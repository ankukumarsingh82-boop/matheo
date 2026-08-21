import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { assignPrincipalClass, fetchPrincipalClasses, fetchPrincipalTeachers } from '../lib/queries';
import { buildTeacherClassName, formatClassTeacherName } from '../lib/teacherClassroom';

export default function PrincipalClassesPage() {
  const qc = useQueryClient();
  const classes = useQuery({ queryKey: ['principal-classes'], queryFn: fetchPrincipalClasses });
  const teachers = useQuery({ queryKey: ['principal-teachers'], queryFn: fetchPrincipalTeachers });
  const assign = useMutation({
    mutationFn: ({ classId, teacherId }: { classId: string; teacherId: string }) =>
      assignPrincipalClass(classId, teacherId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['principal-classes'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
      void qc.invalidateQueries({ queryKey: ['principal-teachers'] });
    },
  });

  const unassigned = (classes.data ?? []).filter((row) => !row.teacher);
  const assigned = (classes.data ?? []).filter((row) => row.teacher);

  const teacherSelect = (classId: string, currentTeacherId?: string | null) => (
    <select
      className="teacher-input"
      defaultValue=""
      onChange={(event) => {
        const teacherId = event.target.value;
        if (!teacherId) return;
        assign.mutate({ classId, teacherId });
        event.currentTarget.value = '';
      }}
    >
      <option value="">{currentTeacherId ? 'Reassign…' : 'Assign teacher…'}</option>
      {(teachers.data ?? [])
        .filter((teacher) => teacher.id !== currentTeacherId)
        .map((teacher) => (
          <option key={teacher.id} value={teacher.id}>{teacher.name}</option>
        ))}
    </select>
  );

  return (
    <PrincipalShell title="Classes">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Classes</h1>
            <p className="teacher-muted">Move a class to another teacher without losing students or worksheets.</p>
          </div>
        </div>
        {classes.error ? (
          <TeacherErrorState error={classes.error} title="Classes could not load" action={{ label: 'Try again', onClick: () => void classes.refetch() }} />
        ) : null}
        {assign.error ? <TeacherErrorState error={assign.error} title="Could not assign class" /> : null}

        {unassigned.length ? (
          <section className="principal-warning-card teacher-stack">
            <h2>Needs a teacher</h2>
            {unassigned.map((classRoom) => (
              <div className="teacher-feed-item" key={classRoom.id}>
                <div className="teacher-stack" style={{ gap: 6, width: '100%' }}>
                  <strong>{buildTeacherClassName(classRoom)}</strong>
                  <div className="teacher-muted">{classRoom.studentCount} students · {classRoom.publishedAssignmentCount} published</div>
                  {teacherSelect(classRoom.id)}
                </div>
              </div>
            ))}
          </section>
        ) : null}

        <section className="teacher-panel teacher-stack">
          <h2>All classes</h2>
          {assigned.map((classRoom) => (
            <div className="teacher-feed-item" key={classRoom.id}>
              <div className="teacher-stack" style={{ gap: 6, width: '100%' }}>
                <strong>{buildTeacherClassName(classRoom)}</strong>
                <div className="teacher-muted">
                  {formatClassTeacherName(classRoom.teacher)} · {classRoom.studentCount} students
                </div>
                {teacherSelect(classRoom.id, classRoom.teacher?.id)}
              </div>
            </div>
          ))}
          {!assigned.length ? <div className="teacher-empty">No assigned classes yet.</div> : null}
        </section>
      </div>
    </PrincipalShell>
  );
}
