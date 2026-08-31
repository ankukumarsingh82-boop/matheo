import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { SupportCallStrip } from '../components/support/SupportCallStrip';
import { useAuth } from '../context/AuthContext';
import { createTeacherClass, fetchTeacherClasses } from '../lib/queries';
import { type CanonicalSubject, subjectLabel, subjectsForGrade } from '../lib/subject';
import { buildTeacherClassName, deriveClassIdentity, formatGradeLabel } from '../lib/teacherClassroom';

const GRADE_OPTIONS = ['CLASS_6', 'CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'] as const;

function nextSubjectForGrade(gradeLevel: string, current: CanonicalSubject): CanonicalSubject {
  const allowed = subjectsForGrade(gradeLevel);
  return allowed.includes(current) ? current : 'math';
}

export default function TeacherClassPickerPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [gradeLevel, setGradeLevel] = useState<(typeof GRADE_OPTIONS)[number]>('CLASS_10');
  const [section, setSection] = useState('A');
  const [subject, setSubject] = useState<CanonicalSubject>('math');
  const [createOpen, setCreateOpen] = useState(false);

  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const create = useMutation({
    mutationFn: () => createTeacherClass({
      name: buildTeacherClassName({ gradeLevel, section, name: '' }),
      gradeLevel,
      section,
      subject,
    }),
    onSuccess: async (created) => {
      setSection('A');
      setSubject('math');
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
      navigate(`/app/teacher/classes/${created.id}`);
    },
  });

  const changeGrade = (nextGrade: (typeof GRADE_OPTIONS)[number]) => {
    setGradeLevel(nextGrade);
    setSubject((current) => nextSubjectForGrade(nextGrade, current));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (gradeLevel.trim() && section.trim()) {
      create.mutate();
    }
  };

  if (classes.error) {
    return (
      <TeacherShell title="Classes">
        <TeacherErrorState
          error={classes.error}
          title="Classes could not load"
          action={{ label: 'Try again', onClick: () => void classes.refetch() }}
        />
      </TeacherShell>
    );
  }

  const rows = classes.data ?? [];
  const teacherName = user?.name?.trim() || 'Teacher';
  const forceCreate = !classes.isLoading && rows.length === 0;
  const previewName = buildTeacherClassName({ gradeLevel, section, name: '' });
  const subjectOptions = subjectsForGrade(gradeLevel);

  const formFields = (
    <>
      <div className="teacher-summary-grid">
        <div className="teacher-summary-card">
          <div className="teacher-summary-card__label">Class name</div>
          <div className="teacher-summary-card__value">{previewName}</div>
        </div>
        <div className="teacher-summary-card">
          <div className="teacher-summary-card__label">Subject</div>
          <div className="teacher-summary-card__value">{subjectLabel(subject)}</div>
        </div>
      </div>
      <div className="teacher-two teacher-worksheet-form-row">
        <select value={gradeLevel} onChange={(event) => changeGrade(event.target.value as typeof gradeLevel)}>
          {GRADE_OPTIONS.map((grade) => (
            <option key={grade} value={grade}>{formatGradeLabel(grade)}</option>
          ))}
        </select>
        <input
          value={section}
          maxLength={20}
          onChange={(event) => setSection(event.target.value.toUpperCase().slice(0, 20))}
          placeholder="Section"
        />
      </div>
      <select
        aria-label="Subject"
        value={subject}
        onChange={(event) => setSubject(event.target.value as CanonicalSubject)}
      >
        {subjectOptions.map((option) => (
          <option key={option} value={option}>{subjectLabel(option)}</option>
        ))}
      </select>
      <button className="teacher-button" disabled={create.isPending} type="submit">
        <Plus size={16} /> {create.isPending ? 'Creating…' : 'Create class'}
      </button>
    </>
  );

  return (
    <TeacherShell title="Classes">
      <div className="teacher-stack teacher-page-stack teacher-picker-page">
        <header className="teacher-picker-hero">
          <p className="teacher-picker-hero__eyebrow">Classes</p>
          <h1>Hello, {teacherName}</h1>
          <p className="teacher-muted">
            {forceCreate
              ? 'Create your first class to get started.'
              : 'Select a class to view student analytics or publish worksheets.'}
          </p>
        </header>

        <SupportCallStrip />

        {forceCreate ? (
          <section className="teacher-panel teacher-stack teacher-create-card">
            <div className="teacher-section-head">
              <div>
                <h2>Create your first class</h2>
                <p className="teacher-muted">Choose a grade, section, and subject to continue.</p>
              </div>
            </div>
            <form className="teacher-form" onSubmit={submit}>
              {formFields}
            </form>
            {create.error ? (
              <TeacherErrorState error={create.error} title="Could not create class" />
            ) : null}
          </section>
        ) : (
          <div className="teacher-class-grid">
            {rows.map((classRoom) => {
              const identity = deriveClassIdentity(classRoom);
              return (
                <button
                  className="teacher-class-card"
                  key={classRoom.id}
                  onClick={() => navigate(`/app/teacher/classes/${classRoom.id}`)}
                  type="button"
                >
                  <span className="teacher-class-card__label">{identity.className}</span>
                  <span className="teacher-muted">{identity.subjectLabel}</span>
                  <span className="teacher-muted">{classRoom.studentCount} students</span>
                </button>
              );
            })}
            <button
              className="teacher-class-card teacher-class-card--create"
              onClick={() => setCreateOpen(true)}
              type="button"
            >
              <Plus size={28} />
              <span>Create new class</span>
            </button>
          </div>
        )}

        {createOpen && !forceCreate ? (
          <div className="teacher-modal-backdrop" onClick={() => setCreateOpen(false)} role="presentation">
            <section
              className="teacher-panel teacher-stack teacher-create-card teacher-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="teacher-section-head">
                <div>
                  <h2>Create new class</h2>
                </div>
                <button className="teacher-button secondary" onClick={() => setCreateOpen(false)} type="button">
                  Close
                </button>
              </div>
              <form className="teacher-form" onSubmit={submit}>
                {formFields}
              </form>
              {create.error ? (
                <TeacherErrorState error={create.error} title="Could not create class" />
              ) : null}
            </section>
          </div>
        ) : null}
      </div>
    </TeacherShell>
  );
}
