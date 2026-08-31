import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HubLayout } from '../../components/student/HubLayout';
import { SupportCallStrip } from '../../components/support/SupportCallStrip';
import { fetchStudentClasses } from '../../lib/queries';
import { buildTeacherClassName, formatClassTeacherName, formatSubjectLabel } from '../../lib/teacherClassroom';

function JoinClassModal({
  joinCode,
  onClose,
  onJoin,
  onJoinCodeChange,
}: {
  joinCode: string;
  onClose: () => void;
  onJoin: () => void;
  onJoinCodeChange: (value: string) => void;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div className="student-join-modal-backdrop" onClick={onClose} role="presentation">
      <div
        aria-labelledby="student-join-modal-title"
        aria-modal="true"
        className="student-join-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="student-join-modal__header">
          <div>
            <span className="student-join-modal__eyebrow">Join a class</span>
            <h2 id="student-join-modal-title">Join a new class</h2>
          </div>
          <button aria-label="Close" className="student-join-modal__close" onClick={onClose} type="button">
            ×
          </button>
        </header>
        <div className="student-join-modal__body">
          <div className="student-join-modal__row">
            <Input
              autoFocus
              onChange={(event) => onJoinCodeChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onJoin();
              }}
              placeholder="Enter join code (e.g. MAT-A3K7)"
              style={{ textTransform: 'uppercase' }}
              value={joinCode}
            />
            <button
              className="student-join-modal__submit"
              disabled={!joinCode.trim()}
              onClick={onJoin}
              type="button"
            >
              Join class
            </button>
          </div>
          <p className="student-join-modal__note">
            Use the join code from your teacher — not the class name.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function ClassHubPage() {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [joinOpen, setJoinOpen] = useState(false);
  const classes = useQuery({ queryKey: ['student-classes'], queryFn: fetchStudentClasses });

  const classRows = classes.data ?? [];
  const hasClasses = classRows.length > 0;

  const handleJoinCode = () => {
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) return;
    navigate(`/app/join-class/${trimmed}`);
  };

  return (
    <HubLayout className="student-hub-page">
      <div className="stitch-page stitch-dashboard-page student-class-hub-page">
        <SupportCallStrip />
        {classes.isLoading ? (
          <div className="student-class-hub-page__loading" aria-busy="true" aria-label="Loading your classes">
            <div className="student-class-hub-page__skeleton" />
            <div className="student-class-hub-page__skeleton" />
            <div className="student-class-hub-page__skeleton" />
          </div>
        ) : null}

        {!classes.isLoading && !hasClasses ? (
          <section className="student-class-hub student-class-hub--join-only">
            <div className="student-class-hub__join">
              <span className="student-class-hub__eyebrow">Join a class</span>
              <h2>Join a class to start learning</h2>
              <div className="student-class-hub__join-row">
                <Input
                  onChange={(event) => setJoinCode(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleJoinCode();
                  }}
                  placeholder="Enter join code (e.g. MAT-A3K7)"
                  style={{ textTransform: 'uppercase' }}
                  value={joinCode}
                />
                <Button disabled={!joinCode.trim()} onClick={handleJoinCode} type="button">
                  Join class
                </Button>
              </div>
              <div className="student-class-hub__join-note">
                Use the join code from your teacher — not the class name.
              </div>
            </div>
          </section>
        ) : null}

        {!classes.isLoading && hasClasses ? (
          <section className="student-class-hub-page__grid">
            {classRows.map((classRoom) => (
              <button
                key={classRoom.id}
                className="student-class-hub-card"
                onClick={() => navigate(`/app/classes/${classRoom.id}`)}
                type="button"
              >
                <div className="student-class-hub-card__head">
                  <div className="student-class-hub-card__copy">
                    <strong>{buildTeacherClassName(classRoom)}</strong>
                    <span>{formatSubjectLabel(classRoom.subject)}</span>
                  </div>
                  {classRoom.pendingAssignmentCount > 0 ? (
                    <Badge variant="chip">{classRoom.pendingAssignmentCount} pending</Badge>
                  ) : null}
                </div>
                <div className="student-class-hub-card__teacher">Teacher: {formatClassTeacherName(classRoom.teacher)}</div>
                <div className="student-class-hub-card__action">
                  Open class
                  <ArrowRight size={14} />
                </div>
              </button>
            ))}

            <button
              className="student-class-hub-card student-class-hub-card--join"
              onClick={() => setJoinOpen(true)}
              type="button"
            >
              <span className="student-class-hub-card__join-icon" aria-hidden="true">
                <Plus size={28} />
              </span>
              <strong>Join New Class</strong>
              <span className="student-class-hub-card__join-hint">Enter your teacher&apos;s join code</span>
            </button>
          </section>
        ) : null}

        {joinOpen ? (
          <JoinClassModal
            joinCode={joinCode}
            onClose={() => setJoinOpen(false)}
            onJoin={handleJoinCode}
            onJoinCodeChange={setJoinCode}
          />
        ) : null}
      </div>
    </HubLayout>
  );
}
