import { ArrowLeft, CircleHelp, Settings } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { vedoraLogoUrl } from '@/lib/brandAssets';
import { fetchMe } from '@/lib/queries';
import { getInitials } from '@/lib/user-name';

const SUPPORT_EMAIL = 'support@edvera.app';

export function HubChrome() {
  const navigate = useNavigate();
  const location = useLocation();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const initials = getInitials(me.data?.name);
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
          <button className="student-hub-chrome__brand" onClick={() => navigate('/app')} type="button">
            <img
              alt=""
              aria-hidden="true"
              className="app-brand-logo"
              height={28}
              src={vedoraLogoUrl}
              style={{ objectFit: 'cover' }}
              width={34}
            />
            <span>Vedora</span>
          </button>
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
