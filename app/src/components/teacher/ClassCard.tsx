import { ArrowRight, BookOpen, ClipboardList, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TeacherClassRow } from '../../lib/queries';

export default function ClassCard({ classRoom }: { classRoom: TeacherClassRow }) {
  return (
    <Link to={`/app/teacher/classes/${classRoom.id}`} className="teacher-card teacher-class-card">
      <div className="teacher-card-top">
        <div>
          <div className="teacher-eyebrow">Class workspace</div>
          <h2>{classRoom.name}</h2>
          <div className="teacher-meta">
            <span className="teacher-chip">{classRoom.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'}</span>
            <span className="teacher-chip">{classRoom.subject}</span>
            {classRoom.section ? <span className="teacher-chip">Section {classRoom.section}</span> : null}
          </div>
        </div>
        <span className="teacher-card-arrow"><ArrowRight size={18} /></span>
      </div>
      <div className="teacher-stats">
        <div className="teacher-stat"><strong>{classRoom.studentCount}</strong><span><Users size={13} /> Students</span></div>
        <div className="teacher-stat"><strong>{classRoom.assignmentCount}</strong><span><ClipboardList size={13} /> Homework</span></div>
        <div className="teacher-stat"><strong>{classRoom.pendingSubmissionsCount ?? 0}</strong><span><BookOpen size={13} /> Pending</span></div>
      </div>
      <div className="teacher-card-foot">
        <span className="teacher-muted">
          Join code {classRoom.joinCode ?? 'not generated'} · {(classRoom.weakConceptCount ?? 0) + (classRoom.veryWeakConceptCount ?? 0)} weak concepts
        </span>
        <span className="teacher-chip subtle">{classRoom.joinCodeEnabled ? 'Open' : 'Paused'}</span>
      </div>
    </Link>
  );
}
