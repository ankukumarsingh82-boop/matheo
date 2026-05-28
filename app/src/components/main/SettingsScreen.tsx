import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { del, downloadExport, get, post } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { fetchMe } from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

type Consent = {
  kind: 'DATA_PROCESSING' | 'ANALYTICS' | 'AI_TRAINING' | 'MARKETING';
  active: boolean;
  grantedAt: string | null;
  revokedAt: string | null;
  policyVersion: string | null;
};

export function SettingsScreen() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const consents = useQuery({
    queryKey: ['consents'],
    queryFn: () => get<Consent[]>('/privacy/consents'),
  });
  const [deletingConfirm, setDeletingConfirm] = useState(false);

  const toggle = useMutation({
    mutationFn: async (consent: { kind: Consent['kind']; active: boolean }) => {
      if (consent.active) {
        await del(`/privacy/consents/${consent.kind.toLowerCase()}`);
      } else {
        await post(`/privacy/consents/${consent.kind.toLowerCase()}`, {});
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consents'] }),
  });

  const deleteAccount = useMutation({
    mutationFn: () => del('/users/me'),
    onSuccess: () => {
      void logout();
    },
  });

  const items: Array<{ kind: Consent['kind']; name: string; desc: string; req?: boolean }> = [
    { kind: 'DATA_PROCESSING', name: 'Essential data', desc: 'Required to run lessons, solver history, notes, and reports.', req: true },
    { kind: 'ANALYTICS', name: 'Learning analytics', desc: 'Helps the app surface weak patterns and weekly report insights.' },
    { kind: 'AI_TRAINING', name: 'Improve AI for everyone', desc: 'Allows anonymised samples to improve tutoring quality over time.' },
    { kind: 'MARKETING', name: 'Updates and offers', desc: 'Occasional product emails on new chapters, mocks, and features.' },
  ];

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Settings2 size={12} />} contextLabel="Account settings" name={me.data?.name} />

      <PageIntro
        title="Settings"
        description="Control the account, privacy choices, and export actions that make the study workspace safe and portable."
      />

      <div className="app-dashboard-layout">
        <div className="app-panel-stack">
          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="account" title="Profile" />
              <div className="app-setting-list">
                <div className="app-setting-row">
                  <div className="app-setting-row__body">
                    <div className="app-setting-row__title">Name</div>
                    <div className="app-setting-row__description">{me.data?.name ?? '—'}</div>
                  </div>
                </div>
                <div className="app-setting-row">
                  <div className="app-setting-row__body">
                    <div className="app-setting-row__title">Email</div>
                    <div className="app-setting-row__description">{me.data?.email ?? '—'}</div>
                  </div>
                </div>
                <div className="app-setting-row">
                  <div className="app-setting-row__body">
                    <div className="app-setting-row__title">Role</div>
                    <div className="app-setting-row__description">{me.data?.role ?? 'STUDENT'}</div>
                  </div>
                  <Badge variant="chip">{me.data?.gradeLevel?.replace('CLASS_', 'Class ') ?? 'No class set'}</Badge>
                </div>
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
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Data and trust</div>
            <div className="app-mentor-card__quote">“You should be able to study hard without losing control of your data.”</div>
            <div className="app-mentor-card__meta">
              Export your account, revisit privacy choices, or delete the account entirely if you ever want a clean slate.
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
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="danger zone" title="Delete account" />
              {!deletingConfirm ? (
                <>
                  <div className="app-form-note">This permanently removes progress, notes, and stored account data for this user.</div>
                  <Button onClick={() => setDeletingConfirm(true)} variant="destructive">
                    <Trash2 size={16} />
                    Start account deletion
                  </Button>
                </>
              ) : (
                <>
                  <div className="app-form-note">This action cannot be undone. You can re-register later, but your history in this account will be gone.</div>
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
