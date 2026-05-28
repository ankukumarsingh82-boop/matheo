import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, LogOut, Settings, ShieldCheck, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '../../context/AuthContext';
import { fetchDashboardSummary, fetchMe, fetchMockSummary, fetchReportCurrent } from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';
import { usePwaInstall } from './usePwaInstall';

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
  const summary = useQuery({ queryKey: ['dashboard-me'], queryFn: fetchDashboardSummary });
  const report = useQuery({ queryKey: ['report-current-me'], queryFn: fetchReportCurrent });
  const mocks = useQuery({ queryKey: ['mock-summary-me'], queryFn: fetchMockSummary });
  const { canInstall, install, installed } = usePwaInstall();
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
        description="Account settings, reports, install controls, and admin tools live here so the study flow stays clean everywhere else."
      />

      <div className="app-dashboard-layout">
        <div className="app-panel-stack">
          <Card className="app-profile-card">
            <CardContent className="app-profile-card__content">
              <Avatar className="app-topbar__avatar" style={{ height: 72, width: 72 }}>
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

          <div className="app-grid-2">
            <MetricPanel label="Streak" meta="current rhythm" value={`${summary.data?.streakDays ?? 0}d`} />
            <MetricPanel label="Study time" meta="this week" value={`${(report.data?.totalHours ?? 0).toFixed(1)}h`} />
            <MetricPanel label="Problems" meta="this week" value={`${report.data?.problemsSolved ?? 0}`} />
            <MetricPanel label="Best mock" meta="recent record" value={mocks.data?.bestScore != null ? `${mocks.data.bestScore}` : '—'} />
          </div>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="reports" title="Shortcuts" />
              <div className="app-link-list">
                <Card className="app-link-card" onClick={() => navigate('/app/report')}>
                  <CardContent className="app-link-card__content">
                    <div className="app-link-card__icon">
                      <BarChart3 size={18} />
                    </div>
                    <div className="app-link-card__body">
                      <div className="app-link-card__title">Weekly report</div>
                      <div className="app-link-card__description">Mentor summary, study time, accuracy trends, and the next concept focus.</div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="app-link-card" onClick={() => navigate('/app/me/settings')}>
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

                {me.data?.role === 'ADMIN' ? (
                  <Card className="app-link-card" onClick={() => navigate('/app/admin/ingest')}>
                    <CardContent className="app-link-card__content">
                      <div className="app-link-card__icon">
                        <ShieldCheck size={18} />
                      </div>
                      <div className="app-link-card__body">
                        <div className="app-link-card__title">Content ingestion</div>
                        <div className="app-link-card__description">Review drafts, upload source material, and publish new lessons.</div>
                      </div>
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="app-panel-stack">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Account snapshot</div>
            <div className="app-mentor-card__quote">
              {summary.data?.todayMinutes
                ? `“${summary.data.todayMinutes} minutes logged today. Keep the streak stable and the score will follow.”`
                : '“No study logged today yet. One small session is enough to keep momentum alive.”'}
            </div>
            <div className="app-mentor-card__meta">
              {me.data?.studyGoal ? `Current goal: ${me.data.studyGoal}` : 'Choose a goal and the planner can tune mocks, solver hints, and reports more tightly.'}
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="device" title="Install and access" />
              <div className="app-setting-list">
                <div className="app-setting-row">
                  <div className="app-setting-row__body">
                    <div className="app-setting-row__title">Standalone app</div>
                    <div className="app-setting-row__description">Launch Matheo from the home screen or desktop like a dedicated study app.</div>
                  </div>
                  {canInstall ? (
                    <Button onClick={() => void install()} size="sm" variant="secondary">
                      <Download size={14} />
                      Install
                    </Button>
                  ) : (
                    <Badge variant="chip">{installed ? 'Installed' : 'Browser mode'}</Badge>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="account" title="Actions" />
              <div className="app-action-grid">
                <Button onClick={() => navigate('/app/me/settings')} variant="secondary">
                  <Settings size={16} />
                  Open settings
                </Button>
                <Button onClick={() => void logout()} variant="destructive">
                  <LogOut size={16} />
                  Log out
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
