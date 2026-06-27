import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Copy } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';
import ClassAnnouncementPanel from '../components/teacher/ClassAnnouncementPanel';
import ClassAssignmentPanel from '../components/teacher/ClassAssignmentPanel';
import ClassKnowledgePanel from '../components/teacher/ClassKnowledgePanel';
import ClassStudentList from '../components/teacher/ClassStudentList';
import ClassWorksheetPanel from '../components/teacher/ClassWorksheetPanel';
import LessonPlanPanel from '../components/teacher/LessonPlanPanel';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { fetchClassAnnouncements, fetchTeacherClass } from '../lib/queries';

type Tab = 'overview' | 'knowledge' | 'worksheets' | 'homework' | 'students' | 'announcements' | 'lesson-plans';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'worksheets', label: 'Worksheets' },
  { id: 'homework', label: 'Homework' },
  { id: 'students', label: 'Students' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'lesson-plans', label: 'Lesson Plans' },
];

export default function TeacherClassPage() {
  const { classId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as Tab | null) ?? 'overview';
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });

  const joinLink = classRoom.data?.joinCode ? `${window.location.origin}/app/join-class/${classRoom.data.joinCode}` : '';

  return (
    <TeacherShell>
      {classRoom.isError ? <TeacherErrorState error={classRoom.error} title="Class workspace could not load" /> : null}
      <div className="teacher-stack teacher-stack-lg">
        <section className="teacher-panel">
          <div className="teacher-page-head">
            <div>
              <div className="teacher-eyebrow">Class workspace</div>
              <h1>{classRoom.data?.name ?? 'Class workspace'}</h1>
              <p className="teacher-muted">
                {(classRoom.data?.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade')} · {classRoom.data?.subject ?? 'math'} · {classRoom.data?.studentCount ?? 0} students
              </p>
            </div>
            <div className="teacher-inline-actions">
              <div className="teacher-chip">{classRoom.data?.joinCode ?? 'No code'}</div>
              <button className="teacher-button secondary" type="button" onClick={() => joinLink && navigator.clipboard?.writeText(joinLink)} disabled={!joinLink}>
                <Copy size={16} />
                Copy join link
              </button>
            </div>
          </div>
        </section>

        <div className="teacher-tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={`teacher-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => setSearchParams({ tab: item.id })}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'overview' ? <OverviewTab classId={classId} /> : null}
        {tab === 'knowledge' ? <ClassKnowledgePanel classId={classId} /> : null}
        {tab === 'worksheets' ? <ClassWorksheetPanel classId={classId} gradeLevel={classRoom.data?.gradeLevel} /> : null}
        {tab === 'homework' ? <ClassAssignmentPanel classId={classId} /> : null}
        {tab === 'students' ? <ClassStudentList classId={classId} classRoom={classRoom.data} /> : null}
        {tab === 'announcements' ? <ClassAnnouncementPanel classId={classId} /> : null}
        {tab === 'lesson-plans' ? <LessonPlanPanel classId={classId} gradeLevel={classRoom.data?.gradeLevel} /> : null}
      </div>
    </TeacherShell>
  );
}

function OverviewTab({ classId }: { classId: string }) {
  const announcements = useQuery({
    queryKey: ['class-announcements', classId],
    queryFn: () => fetchClassAnnouncements(classId),
  });

  const pinned = useMemo(
    () => (announcements.data ?? []).filter((announcement) => announcement.pinned).slice(0, 3),
    [announcements.data],
  );

  return (
    <div className="teacher-two teacher-two-balanced">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">What to do next</div>
            <h2>Classroom launch sequence</h2>
          </div>
        </div>
        <div className="teacher-action-grid teacher-action-grid-compact">
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Worksheets</h3>
            <p>Generate a clean draft from NCERT, Exemplar, RD Sharma, RS Agarwal, or your own uploaded copy.</p>
          </div>
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Homework</h3>
            <p>Turn the best worksheet into homework and track submissions once the class roster is active.</p>
          </div>
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Student analytics</h3>
            <p>Open any student to see history, weak concepts, recurring errors, and answer copies.</p>
          </div>
        </div>
      </section>
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Pinned updates</div>
            <h2>Announcements snapshot</h2>
          </div>
        </div>
        {announcements.isError ? <TeacherErrorState error={announcements.error} title="Announcements snapshot failed" /> : null}
        {pinned.length ? pinned.map((announcement) => (
          <div className="teacher-subpanel teacher-stack" key={announcement.id}>
            <div className="teacher-row teacher-row-wrap">
              <strong>{announcement.title}</strong>
              <span className="teacher-chip subtle">Pinned</span>
            </div>
            <p className="teacher-muted">{announcement.body}</p>
          </div>
        )) : <div className="teacher-empty">No pinned announcements yet. Use the Announcements tab to post one.</div>}
      </section>
    </div>
  );
}
