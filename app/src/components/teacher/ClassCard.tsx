import { ArrowRight, BookOpen, ClipboardList, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TeacherClassRow } from '../../lib/queries';
import { formatSubjectLabel } from '../../lib/teacherClassroom';

export default function ClassCard({ classRoom }: { classRoom: TeacherClassRow }) {
  return (
    <Link to={`/app/teacher/classes/${classRoom.id}`} className="teacher-card teacher-card--class" style={{ textDecoration: 'none', color: 'inherit' }}>
      <div className="teacher-card__head">
        <div>
          <h2>{classRoom.name}</h2>
          <div className="teacher-meta">
            <span className="teacher-chip">{classRoom.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'}</span>
            <span className="teacher-chip">{formatSubjectLabel(classRoom.subject)}</span>
            {classRoom.section ? <span className="teacher-chip">Section {classRoom.section}</span> : null}
          </div>
        </div>
        <ArrowRight size={19} color="var(--teacher-primary)" />
      </div>
      <div className="teacher-stats teacher-stats--compact">
        <div className="teacher-stat"><strong>{classRoom.studentCount}</strong><span><Users size={13} /> Students</span></div>
        <div className="teacher-stat"><strong>{classRoom.assignmentCount}</strong><span><ClipboardList size={13} /> Homework</span></div>
        <div className="teacher-stat"><strong>{classRoom.pendingSubmissionsCount ?? 0}</strong><span><BookOpen size={13} /> Pending</span></div>
      </div>
      <div className="teacher-inline-summary">
        <span>{classRoom.joinCode ?? 'Join code pending'}</span>
        <span>{classRoom.joinCodeEnabled ? 'Live' : 'Paused'}</span>
      </div>
    </Link>
  );
}
