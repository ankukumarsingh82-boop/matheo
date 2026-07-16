import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Download, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { del, downloadExport, patch, post } from '../../lib/api';
import { type ConsentStatus, fetchConsents } from '../../lib/consents';
import { useAuth } from '../../context/AuthContext';
import { useTheme, type ThemePreference } from '../../context/ThemeContext';
import { fetchMe, type GradeLevel, type Me, type StudyGoal } from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

type ProfileForm = {
  name: string;
  email: string;
  gradeLevel: GradeLevel | '';
  studyGoal: StudyGoal | '';
};

const gradeOptions: Array<{ value: GradeLevel; label: string }> = [
  { value: 'CLASS_7', label: 'Class 7' },
  { value: 'CLASS_8', label: 'Class 8' },
  { value: 'CLASS_9', label: 'Class 9' },
  { value: 'CLASS_10', label: 'Class 10' },
  { value: 'CLASS_11', label: 'Class 11' },
  { value: 'CLASS_12', label: 'Class 12' },
];

const goalOptions: Array<{ value: StudyGoal; label: string }> = [
  { value: 'BOARD', label: 'Board exams' },
  { value: 'JEE', label: 'JEE / entrance prep' },
  { value: 'SCHOOL', label: 'School progress' },
  { value: 'CATCHUP', label: 'Catch up foundations' },
];

const appVersion = __APP_VERSION__;

function profileDefaults(me: Me | undefined): ProfileForm {
  return {
    name: me?.name ?? '',
    email: me?.email ?? '',
    gradeLevel: me?.gradeLevel ?? '',
    studyGoal: me?.studyGoal ?? '',
  };
}

function extractErrorMessage(error: unknown) {
  const data = (error as { response?: { data?: any } })?.response?.data;
  const message = data?.error?.message ?? data?.message ?? (error as Error)?.message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : 'Could not save profile changes.';
}

export function SettingsScreen() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const consents = useQuery({
    queryKey: ['consents'],
    queryFn: fetchConsents,
  });
  const [deletingConfirm, setDeletingConfirm] = useState(false);
  const [profile, setProfile] = useState<ProfileForm>(profileDefaults(undefined));
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  useEffect(() => {
    setProfile(profileDefaults(me.data));
  }, [me.data]);

  const toggle = useMutation({
    mutationFn: async (consent: { kind: ConsentStatus['kind']; active: boolean }) => {
      if (consent.active) {
        await del(`/privacy/consents/${consent.kind.toLowerCase()}`);
      } else {
        await post(`/privacy/consents/${consent.kind.toLowerCase()}`, {});
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consents'] }),
  });

  const updateProfile = useMutation({
    mutationFn: () =>
      patch<Me>('/users/me', {
        name: profile.name.trim(),
        gradeLevel: profile.gradeLevel || undefined,
        studyGoal: profile.studyGoal || undefined,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data);
      void qc.invalidateQueries({ queryKey: ['me'] });
      setProfile(profileDefaults(data));
      setProfileNotice('Profile updated.');
    },
    onError: (error) => {
      setProfileNotice(extractErrorMessage(error));
    },
  });

  const deleteAccount = useMutation({
    mutationFn: () => del('/users/me'),
    onSuccess: () => {
      void logout();
    },
  });

  const items: Array<{ kind: ConsentStatus['kind']; name: string; desc: string; req?: boolean }> = [
    { kind: 'DATA_PROCESSING', name: 'Essential data', desc: 'Required to run lessons, solver history, notes, and reports.', req: true },
    { kind: 'ANALYTICS', name: 'Learning analytics', desc: 'Helps the app surface weak patterns and weekly report insights.' },
    { kind: 'AI_TRAINING', name: 'Improve AI for everyone', desc: 'Allows anonymised samples to improve tutoring quality over time.' },
    { kind: 'MARKETING', name: 'Updates and offers', desc: 'Occasional product emails on new chapters, mocks, and features.' },
  ];

  const initialProfile = profileDefaults(me.data);
  const hasProfileChanges =
    profile.name.trim() !== initialProfile.name
    || profile.gradeLevel !== initialProfile.gradeLevel
    || profile.studyGoal !== initialProfile.studyGoal;

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Settings2 size={12} />} contextLabel="Account settings" name={me.data?.name} />

      <PageIntro title="Settings" description="Manage profile details, privacy controls, exports, and account actions." />

      <div className="app-dashboard-layout">
        <div className="app-panel-stack">
          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="account" title="Profile" />
              <div className="app-settings-profile-grid">
                <div className="app-field">
                  <label className="app-field__label">Name</label>
                  <Input
                    onChange={(event) => {
                      setProfileNotice(null);
                      setProfile((current) => ({ ...current, name: event.target.value }));
                    }}
                    placeholder="Your name"
                    value={profile.name}
                  />
                </div>
                <div className="app-field">
                  <label className="app-field__label">Email</label>
                  <Input
                    placeholder="you@example.com"
                    readOnly
                    type="email"
                    value={profile.email}
                  />
                </div>
              </div>

              <div className="app-settings-profile-grid">
                <div className="app-field">
                  <label className="app-field__label">Class</label>
                  <div className="app-select-wrap">
                    <select
                      className="app-select"
                      onChange={(event) => {
                        setProfileNotice(null);
                        setProfile((current) => ({ ...current, gradeLevel: event.target.value as GradeLevel | '' }));
                      }}
                      value={profile.gradeLevel}
                    >
                      <option value="">Select class</option>
                      {gradeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="app-select-icon" size={16} />
                  </div>
                </div>
                <div className="app-field">
                  <label className="app-field__label">Study goal</label>
                  <div className="app-select-wrap">
                    <select
                      className="app-select"
                      onChange={(event) => {
                        setProfileNotice(null);
                        setProfile((current) => ({ ...current, studyGoal: event.target.value as StudyGoal | '' }));
                      }}
                      value={profile.studyGoal}
                    >
                      <option value="">Select goal</option>
                      {goalOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="app-select-icon" size={16} />
                  </div>
                </div>
              </div>

              <div className="app-setting-row">
                <div className="app-setting-row__body">
                  <div className="app-setting-row__title">Role</div>
                  <div className="app-setting-row__description">Managed by the system, so it stays read-only here.</div>
                </div>
                <Badge variant="chip">{me.data?.role ?? 'STUDENT'}</Badge>
              </div>

              {profileNotice ? <div className="app-form-note">{profileNotice}</div> : null}

              <div className="app-action-grid">
                <Button
                  disabled={
                    updateProfile.isPending
                    || !hasProfileChanges
                    || profile.name.trim().length < 2
                  }
                  onClick={() => updateProfile.mutate()}
                  variant="default"
                >
                  {updateProfile.isPending ? 'Saving...' : 'Save changes'}
                </Button>
                <Button
                  disabled={updateProfile.isPending || !hasProfileChanges}
                  onClick={() => {
                    setProfile(profileDefaults(me.data));
                    setProfileNotice(null);
                  }}
                  variant="secondary"
                >
                  Reset
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="privacy" title="Consent controls" />
              <div className="app-setting-list">
                {items.map((item) => {
                  const active = consents.data?.find((consent) => consent.kind === item.kind)?.active ?? !!item.req;

                  return (
                    <div key={item.kind} className="app-setting-row">
                      <div className="app-setting-row__body">
                        <div className="app-setting-row__title">
                          {item.name}
                          {item.req ? <Badge variant="chip" style={{ marginLeft: 8 }}>Required</Badge> : null}
                        </div>
                        <div className="app-setting-row__description">{item.desc}</div>
                      </div>
                      <button
                        className={`app-toggle-button${active ? ' app-toggle-button--active' : ''}`}
                        disabled={item.req || toggle.isPending}
                        onClick={() => !item.req && toggle.mutate({ kind: item.kind, active })}
                        type="button"
                      >
                        {active ? 'On' : 'Off'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="app-panel-stack">
          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="display" title="Appearance" />
              <div className="app-setting-row">
                <div className="app-setting-row__body">
                  <div className="app-setting-row__title">Theme</div>
                  <div className="app-setting-row__description">Use a light theme, dark theme, or follow this device.</div>
                </div>
                <div className="app-theme-options" aria-label="Theme preference">
                  {(['light', 'system', 'dark'] as ThemePreference[]).map((option) => (
                    <button
                      aria-pressed={theme === option}
                      className={`app-theme-option${theme === option ? ' app-theme-option--active' : ''}`}
                      key={option}
                      onClick={() => setTheme(option)}
                      type="button"
                    >
                      {option[0].toUpperCase() + option.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Privacy</div>
            <div className="app-mentor-card__quote">Manage exports, consent choices, and account removal from one place.</div>
            <div className="app-mentor-card__meta">
              Your profile data and tutoring history stay portable and removable here.
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="portable" title="Your data" />
              <div className="app-action-grid">
                <Button onClick={() => downloadExport()} variant="secondary">
                  <Download size={16} />
                  Download JSON export
                </Button>
                <Button onClick={() => void logout()} variant="secondary">Log out</Button>
              </div>
              <div className="app-form-note">Version {appVersion}</div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="danger zone" title="Delete account" />
              {!deletingConfirm ? (
                <>
                  <div className="app-form-note">This permanently removes progress, notes, and stored account data.</div>
                  <Button onClick={() => setDeletingConfirm(true)} variant="destructive">
                    <Trash2 size={16} />
                    Start account deletion
                  </Button>
                </>
              ) : (
                <>
                  <div className="app-form-note">This cannot be undone. You can re-register later, but this history will be gone.</div>
                  <div className="app-action-grid">
                    <Button onClick={() => setDeletingConfirm(false)} variant="secondary">Cancel</Button>
                    <Button disabled={deleteAccount.isPending} onClick={() => deleteAccount.mutate()} variant="destructive">
                      {deleteAccount.isPending ? 'Deleting...' : 'Delete permanently'}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-note-preview">
              <div className="app-note-preview__icon">
                <ShieldCheck size={18} />
              </div>
              <div className="app-note-preview__body">
                <div className="app-note-preview__title">Back to profile</div>
                <div className="app-note-preview__text">Return to your account overview and shortcuts.</div>
              </div>
              <Button onClick={() => navigate('/app/me')} size="sm" variant="subtle">Open</Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
