import { ArrowRight, BookOpen, ClipboardList, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TeacherClassRow } from '../../lib/queries';

export default function ClassCard({ classRoom }: { classRoom: TeacherClassRow }) {
  return (
    <Link to={`/teacher/classes/${classRoom.id}`} className="teacher-card" style={{ textDecoration: 'none', color: 'inherit' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h2>{classRoom.name}</h2>
          <div className="teacher-meta">
            <span className="teacher-chip">{classRoom.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'}</span>
            <span className="teacher-chip">{classRoom.subject}</span>
            {classRoom.section ? <span className="teacher-chip">Section {classRoom.section}</span> : null}
          </div>
        </div>
        <ArrowRight size={19} color="#1d74ff" />
      </div>
      <div className="teacher-stats">
        <div className="teacher-stat"><strong>{classRoom.studentCount}</strong><span><Users size={13} /> Students</span></div>
        <div className="teacher-stat"><strong>{classRoom.assignmentCount}</strong><span><ClipboardList size={13} /> Work</span></div>
        <div className="teacher-stat"><strong>{classRoom.pendingSubmissionsCount ?? 0}</strong><span><BookOpen size={13} /> Pending</span></div>
      </div>
    </Link>
  );
}
