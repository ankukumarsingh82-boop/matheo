import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PrincipalShell from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { assignPrincipalClass, fetchPrincipalClasses, fetchPrincipalTeachers } from '../lib/queries';
import { buildTeacherClassName, formatClassTeacherName } from '../lib/teacherClassroom';

type PendingAssign = {
  classId: string;
  className: string;
  fromName: string;
  toTeacherId: string;
  toName: string;
};

export default function PrincipalClassesPage() {
  const qc = useQueryClient();
  const [pending, setPending] = useState<PendingAssign | null>(null);
  const classes = useQuery({ queryKey: ['principal-classes'], queryFn: fetchPrincipalClasses });
  const teachers = useQuery({ queryKey: ['principal-teachers'], queryFn: fetchPrincipalTeachers });
  const assign = useMutation({
    mutationFn: ({ classId, teacherId }: { classId: string; teacherId: string }) =>
      assignPrincipalClass(classId, teacherId),
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ['principal-classes'] });
      void qc.invalidateQueries({ queryKey: ['principal-overview'] });
      void qc.invalidateQueries({ queryKey: ['principal-teachers'] });
    },
  });

  const unassigned = (classes.data ?? []).filter((row) => !row.teacher);
  const assigned = (classes.data ?? []).filter((row) => row.teacher);

  const teacherSelect = ({
    classId,
    className,
    currentTeacherId,
    currentTeacherName,
  }: {
    classId: string;
    className: string;
    currentTeacherId?: string | null;
    currentTeacherName?: string | null;
  }) => (
    <select
      className="teacher-input principal-class-card__action"
      defaultValue=""
      onChange={(event) => {
        const teacherId = event.target.value;
        const toTeacher = (teachers.data ?? []).find((teacher) => teacher.id === teacherId);
        event.currentTarget.value = '';
        if (!teacherId || !toTeacher) return;
        if (currentTeacherId) {
          setPending({
            classId,
            className,
            fromName: currentTeacherName || 'the current teacher',
            toTeacherId: teacherId,
            toName: toTeacher.name,
          });
          return;
        }
        assign.mutate({ classId, teacherId });
      }}
    >
      <option value="">{currentTeacherId ? 'Change teacher' : 'Assign teacher…'}</option>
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
            {unassigned.map((classRoom) => {
              const className = buildTeacherClassName(classRoom);
              return (
                <div className="teacher-feed-item principal-class-card principal-class-card--unassigned" key={classRoom.id}>
                  <div className="principal-class-card__class">
                    <span className="teacher-join-card__label">Class</span>
                    <strong>{className}</strong>
                  </div>
                  <div className="principal-class-card__stat">
                    <span className="teacher-join-card__label">Students</span>
                    <strong>{classRoom.studentCount}</strong>
                  </div>
                  <div className="principal-class-card__stat">
                    <span className="teacher-join-card__label">Published</span>
                    <strong>{classRoom.publishedAssignmentCount}</strong>
                  </div>
                  {teacherSelect({ classId: classRoom.id, className })}
                </div>
              );
            })}
          </section>
        ) : null}

        <section className="teacher-panel teacher-stack">
          <h2>All classes</h2>
          {assigned.map((classRoom) => {
            const className = buildTeacherClassName(classRoom);
            const teacherName = formatClassTeacherName(classRoom.teacher);
            return (
              <div
                className="teacher-feed-item principal-class-card"
                key={`${classRoom.id}-${classRoom.teacher?.id ?? 'none'}`}
              >
                <div className="principal-class-card__class">
                  <span className="teacher-join-card__label">Class</span>
                  <strong>{className}</strong>
                </div>
                <div className="principal-class-card__teacher">
                  <span className="teacher-join-card__label">Current teacher</span>
                  <strong>{teacherName}</strong>
                </div>
                <div className="principal-class-card__stat">
                  <span className="teacher-join-card__label">Students</span>
                  <strong>{classRoom.studentCount}</strong>
                </div>
                {teacherSelect({
                  classId: classRoom.id,
                  className,
                  currentTeacherId: classRoom.teacher?.id,
                  currentTeacherName: teacherName,
                })}
              </div>
            );
          })}
          {!assigned.length ? <div className="teacher-empty">No assigned classes yet.</div> : null}
        </section>
      </div>

      {pending ? (
        <div className="teacher-modal-backdrop" onClick={() => !assign.isPending && setPending(null)} role="presentation">
          <section
            aria-labelledby="change-teacher-title"
            aria-modal="true"
            className="teacher-modal teacher-panel teacher-stack"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="teacher-section-head">
              <div>
                <h2 id="change-teacher-title">Are you sure you want to change the teacher?</h2>
                <p className="teacher-muted">
                  {pending.className}: {pending.fromName} → {pending.toName}. Students and worksheets stay with the class.
                </p>
              </div>
            </div>
            <div className="teacher-card-actions">
              <button
                className="teacher-button ghost"
                disabled={assign.isPending}
                onClick={() => setPending(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="teacher-button"
                disabled={assign.isPending}
                onClick={() => assign.mutate({ classId: pending.classId, teacherId: pending.toTeacherId })}
                type="button"
              >
                {assign.isPending ? 'Changing…' : 'Yes, change teacher'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </PrincipalShell>
  );
}
