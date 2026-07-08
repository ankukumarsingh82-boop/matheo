import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Flame } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useState } from 'react';
import { HubLayout } from '../../components/student/HubLayout';
import { EmptyState } from '../../components/main/AppScaffold';
import { fetchMe, fetchStreak, fetchStudentClasses } from '../../lib/queries';
import { buildTeacherClassName } from '../../lib/teacherClassroom';
import { getFirstName } from '../../lib/user-name';

export default function ClassHubPage() {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const streak = useQuery({ queryKey: ['streak'], queryFn: fetchStreak });
  const classes = useQuery({ queryKey: ['student-classes'], queryFn: fetchStudentClasses });

  const firstName = getFirstName(me.data?.name, 'friend');
  const streakDays = streak.data?.days ?? 0;
  const classRows = classes.data ?? [];

  const handleJoinCode = () => {
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) return;
    navigate(`/app/join-class/${trimmed}`);
  };

  return (
    <HubLayout className="student-hub-page">
      <div className="stitch-page stitch-dashboard-page student-class-hub-page">
        <header className="stitch-dashboard-hero">
          <div className="stitch-dashboard-hero__copy">
            <span className="stitch-dashboard-hero__eyebrow">Your classes</span>
            <div className="stitch-dashboard-header__row">
              <h1>{`Welcome back, ${firstName}.`}</h1>
              <div className="stitch-dashboard-streak" aria-label={`${streakDays} day streak`}>
                <span className="stitch-dashboard-streak__label">Streak</span>
                <span className="stitch-dashboard-streak__icon" aria-hidden="true">
                  <Flame size={18} />
                </span>
                <span className="stitch-dashboard-streak__value">{streakDays}</span>
              </div>
            </div>
            <p>Pick a class to open your dashboard, or join a new one with your teacher&apos;s code.</p>
          </div>
        </header>

        <section className="student-class-hub student-class-hub--join-only">
          <div className="student-class-hub__join">
            <span className="student-class-hub__eyebrow">Join a class</span>
            <h2>Join a class to start learning</h2>
            <div className="student-class-hub__join-row">
              <Input
                onChange={(event) => setJoinCode(event.target.value)}
                placeholder="Enter join code (e.g. MAT-A3K7)"
                style={{ textTransform: 'uppercase' }}
                value={joinCode}
              />
              <Button disabled={!joinCode.trim()} onClick={handleJoinCode} type="button">
                Join class
              </Button>
            </div>
            <div className="student-class-hub__join-note">Use the join code from your teacher — not the class name.</div>
          </div>
        </section>

        {classes.isLoading ? (
          <div className="student-class-hub-page__loading" aria-busy="true" aria-label="Loading your classes">
            <div className="student-class-hub-page__skeleton" />
            <div className="student-class-hub-page__skeleton" />
            <div className="student-class-hub-page__skeleton" />
          </div>
        ) : null}

        {!classes.isLoading && !classRows.length ? (
          <EmptyState
            description="Enter your teacher's join code above to get started."
            title="No classes yet"
          />
        ) : null}

        {classRows.length ? (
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
                    <span>{classRoom.subject}</span>
                  </div>
                  {classRoom.pendingAssignmentCount > 0 ? (
                    <Badge variant="chip">{classRoom.pendingAssignmentCount} pending</Badge>
                  ) : null}
                </div>
                <div className="student-class-hub-card__teacher">Teacher: {classRoom.teacher.name}</div>
                <div className="student-class-hub-card__action">
                  Open class
                  <ArrowRight size={14} />
                </div>
              </button>
            ))}
          </section>
        ) : null}
      </div>
    </HubLayout>
  );
}
