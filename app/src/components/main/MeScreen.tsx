import { useQuery } from '@tanstack/react-query';
import { BarChart3, LogOut, Settings, ShieldCheck, Sparkles } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '../../context/AuthContext';
import { fetchMe } from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

const gradeLabels: Record<string, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

export function MeScreen() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const userName = me.data?.name ?? 'Aarav';
  const initials = userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'A';

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Sparkles size={12} />} contextLabel="Profile and account" name={userName} />

      <PageIntro
        title="Me"
        description="Account settings, weekly reports, and admin tools stay tucked here so the study flow above can stay uncluttered."
      />

      <Card className="app-profile-card">
        <CardContent className="app-profile-card__content">
          <Avatar className="app-topbar__avatar" style={{ height: 60, width: 60 }}>
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="app-profile-card__body">
            <div className="app-profile-card__name">{userName}</div>
            <div className="app-profile-card__email">{me.data?.email ?? '—'}</div>
            <div className="app-inline-meta">
              <Badge variant="default">{me.data?.role ?? 'STUDENT'}</Badge>
              {me.data?.gradeLevel ? <Badge variant="chip">{gradeLabels[me.data.gradeLevel] ?? me.data.gradeLevel}</Badge> : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <SectionHeading meta="Reports" title="Shortcuts" />
      <div className="app-link-list">
        <Card className="app-link-card" onClick={() => navigate('/app/report')}>
          <CardContent className="app-link-card__content">
            <div className="app-link-card__icon">
              <BarChart3 size={18} />
            </div>
            <div className="app-link-card__body">
                <div className="app-link-card__title">Weekly report</div>
                <div className="app-link-card__description">Mentor summary, study time, and the next concept focus.</div>
              </div>
            </CardContent>
          </Card>

        <Link style={{ textDecoration: 'none' }} to="/app/me/settings">
          <Card className="app-link-card">
            <CardContent className="app-link-card__content">
              <div className="app-link-card__icon">
                <Settings size={18} />
              </div>
              <div className="app-link-card__body">
                <div className="app-link-card__title">Settings</div>
                <div className="app-link-card__description">Privacy, data controls, reminders, and account details.</div>
              </div>
            </CardContent>
          </Card>
        </Link>

        {me.data?.role === 'ADMIN' ? (
          <Card className="app-link-card" onClick={() => navigate('/app/admin/ingest')}>
            <CardContent className="app-link-card__content">
              <div className="app-link-card__icon">
                <ShieldCheck size={18} />
              </div>
              <div className="app-link-card__body">
                <div className="app-link-card__title">Content ingestion</div>
                <div className="app-link-card__description">Review drafts, upload source material, and publish new chapters.</div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card className="app-link-card" onClick={() => void logout()}>
          <CardContent className="app-link-card__content">
            <div className="app-link-card__icon" style={{ background: 'var(--app-danger-soft)', color: 'var(--app-danger)' }}>
              <LogOut size={18} />
            </div>
            <div className="app-link-card__body">
              <div className="app-link-card__title">Log out</div>
              <div className="app-link-card__description">Sign out and return to the login flow.</div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="app-footnote">Matheo · mobile-first PWA shell</div>
    </AppScaffold>
  );
}
