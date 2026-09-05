import { useQuery } from '@tanstack/react-query';
import { BarChart3, Brain, ClipboardList, Download, LogOut, School, Settings, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '../../context/AuthContext';
import { fetchDashboardSummary, fetchMe, fetchReportCurrent } from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { ConsentPromptCard } from './ConsentPromptCard';
import { TabBar } from './TabBar';
import { usePwaInstall } from './usePwaInstall';
import { getDisplayName, getInitials } from '../../lib/user-name';

const gradeLabels: Record<string, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

export function MeScreen({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const summary = useQuery({ queryKey: ['dashboard-me'], queryFn: fetchDashboardSummary });
  const report = useQuery({ queryKey: ['report-current-me'], queryFn: fetchReportCurrent });
  const { canInstall, install, installed } = usePwaInstall();
  const userName = getDisplayName(me.data?.name);
  const initials = getInitials(me.data?.name);
  const accountAgeDays = me.data?.createdAt
    ? Math.floor((Date.now() - new Date(me.data.createdAt).getTime()) / 86400000)
    : 0;

  const page = (
    <>
      {!embedded ? (
        <AppTopBar contextIcon={<Settings size={12} />} contextLabel="Profile and account" name={userName} />
      ) : null}

      <PageIntro title="Me" description="Account, study rhythm, installs, and shortcuts in one place." />

      <div className="app-me-shell">
        <div className="app-me-main">
          <Card className="app-me-hero">
            <CardContent className="app-me-hero__content">
              <Avatar className="app-topbar__avatar" style={{ height: 84, width: 84 }}>
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="app-me-hero__body">
                <span className="app-inline-metric">Account lounge</span>
                <h2 className="app-me-hero__title">{userName}</h2>
                <div className="app-profile-card__email">{me.data?.email || me.data?.phone || '—'}</div>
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
            <MetricPanel label="Accuracy" meta="this week" value={`${Math.round(report.data?.accuracyPct ?? 0)}%`} />
          </div>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="shortcuts" title="Shortcuts" />
              <div className="app-shortcut-grid">
                <button className="app-shortcut-card" onClick={() => navigate('/app/report')} type="button">
                  <div className="app-shortcut-card__icon">
                    <BarChart3 size={18} />
                  </div>
                  <div className="app-shortcut-card__title">Weekly report</div>
                  <div className="app-shortcut-card__description">Study time, accuracy, and next focus.</div>
                </button>

                <button className="app-shortcut-card" onClick={() => navigate('/app/me/settings')} type="button">
                  <div className="app-shortcut-card__icon">
                    <Settings size={18} />
                  </div>
                  <div className="app-shortcut-card__title">Settings</div>
                  <div className="app-shortcut-card__description">
                    {embedded ? 'Name, password, and log out.' : 'Privacy, data controls, and account details.'}
                  </div>
                </button>

                {me.data?.role === 'ADMIN' || me.data?.adminConsoleAccess ? (
                  <button className="app-shortcut-card" onClick={() => navigate('/app/admin/ingest')} type="button">
                    <div className="app-shortcut-card__icon">
                      <ShieldCheck size={18} />
                    </div>
                    <div className="app-shortcut-card__title">Content ingestion</div>
                    <div className="app-shortcut-card__description">Review drafts and publish lessons.</div>
                  </button>
                ) : null}

                {me.data?.adminConsoleAccess ? (
                  <button className="app-shortcut-card" onClick={() => navigate('/app/admin/review')} type="button">
                    <div className="app-shortcut-card__icon">
                      <ClipboardList size={18} />
                    </div>
                    <div className="app-shortcut-card__title">Pilot review</div>
                    <div className="app-shortcut-card__description">Monitor worksheets, OCR, and grading artifacts.</div>
                  </button>
                ) : null}

                {me.data?.adminConsoleAccess ? (
                  <button className="app-shortcut-card" onClick={() => navigate('/app/admin/cognitive')} type="button">
                    <div className="app-shortcut-card__icon">
                      <Brain size={18} />
                    </div>
                    <div className="app-shortcut-card__title">Cognitive explorer</div>
                    <div className="app-shortcut-card__description">
                      Inspect per-student mastery deltas, evidence, and chapter memory notes.
                    </div>
                  </button>
                ) : null}

                {me.data?.adminConsoleAccess ? (
                  <button className="app-shortcut-card" onClick={() => navigate('/app/admin/schools')} type="button">
                    <div className="app-shortcut-card__icon">
                      <School size={18} />
                    </div>
                    <div className="app-shortcut-card__title">Schools</div>
                    <div className="app-shortcut-card__description">Create schools and principal accounts.</div>
                  </button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {embedded ? null : (
            <ConsentPromptCard
              allowLabel="Allow product updates"
              description="Get occasional emails about new chapters, mocks, and major platform improvements once you have settled in."
              kind="MARKETING"
              placement="me"
              snoozeDays={14}
              title="Stay in the loop"
              visible={accountAgeDays >= 7}
            />
          )}
        </div>

        <div className="app-me-side">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Account snapshot</div>
            <div className="app-mentor-card__quote">
              {summary.data?.todayMinutes
                ? `“${summary.data.todayMinutes} minutes logged today. Keep the streak stable and the score will follow.”`
                : '“No study logged today yet. One small session is enough to keep momentum alive.”'}
            </div>
            <div className="app-mentor-card__meta">
              {me.data?.studyGoal ? `Current goal: ${me.data.studyGoal}` : 'Choose a goal to tune mocks, hints, and reports.'}
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="device" title="Install and access" />
              <div className="app-setting-list">
                <div className="app-setting-row">
                  <div className="app-setting-row__body">
                    <div className="app-setting-row__title">Standalone app</div>
                    <div className="app-setting-row__description">Launch Vedora from the desktop or home screen.</div>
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
    </>
  );

  if (embedded) return page;

  return (
    <AppScaffold footer={<TabBar />}>
      {page}
    </AppScaffold>
  );
}
