import { ArrowLeft, CircleHelp, Flame, Settings } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { vedoraLogoUrl } from '@/lib/brandAssets';
import { fetchMe, fetchStreak } from '@/lib/queries';
import { getFirstName, getInitials } from '@/lib/user-name';

const SUPPORT_EMAIL = 'support@edvera.app';

export function HubChrome() {
  const navigate = useNavigate();
  const location = useLocation();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const streak = useQuery({
    queryKey: ['streak'],
    queryFn: fetchStreak,
    enabled: location.pathname === '/app',
  });
  const initials = getInitials(me.data?.name);
  const firstName = getFirstName(me.data?.name, 'friend');
  const streakDays = streak.data?.days ?? 0;
  const showBack = location.pathname !== '/app';

  return (
    <header className="student-hub-chrome">
      <div className="student-hub-chrome__leading">
        {showBack ? (
          <button className="student-hub-chrome__back" onClick={() => navigate('/app')} type="button">
            <ArrowLeft size={18} />
            <span>Back to classes</span>
          </button>
        ) : (
          <>
            <button className="student-hub-chrome__brand" onClick={() => navigate('/app')} type="button">
              <img
                alt=""
                aria-hidden="true"
                className="app-brand-logo"
                height={34}
                src={vedoraLogoUrl}
                style={{ objectFit: 'cover' }}
                width={34}
              />
              <span>Vedora</span>
            </button>
            <div className="student-hub-chrome__welcome">
              <span className="student-hub-chrome__welcome-text">{`Welcome back, ${firstName}`}</span>
              <div className="student-hub-chrome__streak" aria-label={`${streakDays} day streak`}>
                <Flame size={18} aria-hidden="true" />
                <span>{streakDays}</span>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="student-hub-chrome__actions">
        <button
          aria-label="Settings"
          className="student-hub-chrome__icon"
          onClick={() => navigate('/app/me/settings')}
          type="button"
        >
          <Settings size={20} />
        </button>
        <button
          aria-label="Support"
          className="student-hub-chrome__icon"
          onClick={() => {
            window.location.href = `mailto:${SUPPORT_EMAIL}`;
          }}
          type="button"
        >
          <CircleHelp size={20} />
        </button>
        <button
          aria-label="Open profile"
          className="student-hub-chrome__avatar"
          onClick={() => navigate('/app/me')}
          type="button"
        >
          <span>{initials}</span>
        </button>
      </div>
    </header>
  );
}
