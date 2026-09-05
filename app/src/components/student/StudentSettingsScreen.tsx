import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { del, patch, post } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { fetchMe, type Me } from '../../lib/queries';
import { PageIntro, SectionHeading } from '../main/AppScaffold';

function extractErrorMessage(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: any } })?.response?.data;
  const message = data?.error?.message ?? data?.message ?? (error as Error)?.message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : fallback;
}

export function StudentSettingsScreen() {
  const { logout } = useAuth();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const [name, setName] = useState('');
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [deletingConfirm, setDeletingConfirm] = useState(false);

  useEffect(() => {
    setName(me.data?.name ?? '');
  }, [me.data?.name]);

  const savedName = me.data?.name?.trim() ?? '';
  const trimmedName = name.trim();
  const hasNameChanges = trimmedName !== savedName;

  const updateName = useMutation({
    mutationFn: () => patch<Me>('/users/me', { name: trimmedName }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data);
      void qc.invalidateQueries({ queryKey: ['me'] });
      setName(data.name);
      setProfileNotice('Name saved.');
    },
    onError: (error) => {
      setProfileNotice(extractErrorMessage(error, 'Could not save your name.'));
    },
  });

  const changePassword = useMutation({
    mutationFn: () => post('/users/me/password', { current: currentPassword, next: nextPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNextPassword('');
      setConfirmPassword('');
      setPasswordNotice('Password updated.');
    },
    onError: (error) => {
      setPasswordNotice(extractErrorMessage(error, 'Could not change password.'));
    },
  });

  const deleteAccount = useMutation({
    mutationFn: () => del('/users/me'),
    onSuccess: () => {
      void logout();
    },
  });

  const passwordReady =
    currentPassword.length > 0
    && nextPassword.length >= 8
    && nextPassword === confirmPassword;

  return (
    <div className="student-settings">
      <div className="student-settings__head">
        <PageIntro description="Your account on Vedora." title="Settings" />
        <Button
          className="student-settings__logout"
          onClick={() => void logout()}
          size="sm"
          type="button"
          variant="outline"
        >
          <LogOut size={16} />
          Log out
        </Button>
      </div>

        <Card>
          <CardContent className="app-panel-stack">
            <SectionHeading title="Your account" />
            <div className="app-field">
              <label className="app-field__label" htmlFor="student-settings-name">Name</label>
              <Input
                autoComplete="name"
                id="student-settings-name"
                onChange={(event) => {
                  setProfileNotice(null);
                  setName(event.target.value);
                }}
                placeholder="Your name"
                value={name}
              />
            </div>
            <div className="app-field">
              <label className="app-field__label" htmlFor="student-settings-email">Email</label>
              <Input
                autoComplete="email"
                id="student-settings-email"
                placeholder="you@example.com"
                readOnly
                type="email"
                value={me.data?.email ?? ''}
              />
              <p className="student-settings__hint">This is the email you use to sign in.</p>
            </div>
            {profileNotice ? <div className="app-form-note">{profileNotice}</div> : null}
            <Button
              disabled={updateName.isPending || !hasNameChanges || trimmedName.length < 2}
              onClick={() => updateName.mutate()}
              type="button"
            >
              {updateName.isPending ? 'Saving...' : 'Save name'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="app-panel-stack">
            <SectionHeading title="Password" />
            <div className="app-field">
              <label className="app-field__label" htmlFor="student-settings-current-password">Current password</label>
              <Input
                autoComplete="current-password"
                id="student-settings-current-password"
                onChange={(event) => {
                  setPasswordNotice(null);
                  setCurrentPassword(event.target.value);
                }}
                type="password"
                value={currentPassword}
              />
            </div>
            <div className="app-field">
              <label className="app-field__label" htmlFor="student-settings-new-password">New password</label>
              <Input
                autoComplete="new-password"
                id="student-settings-new-password"
                onChange={(event) => {
                  setPasswordNotice(null);
                  setNextPassword(event.target.value);
                }}
                type="password"
                value={nextPassword}
              />
              <p className="student-settings__hint">Use at least 8 characters.</p>
            </div>
            <div className="app-field">
              <label className="app-field__label" htmlFor="student-settings-confirm-password">Confirm new password</label>
              <Input
                autoComplete="new-password"
                id="student-settings-confirm-password"
                onChange={(event) => {
                  setPasswordNotice(null);
                  setConfirmPassword(event.target.value);
                }}
                type="password"
                value={confirmPassword}
              />
            </div>
            {nextPassword && confirmPassword && nextPassword !== confirmPassword ? (
              <div className="app-form-note">New passwords do not match.</div>
            ) : null}
            {passwordNotice ? <div className="app-form-note">{passwordNotice}</div> : null}
            <Button
              disabled={changePassword.isPending || !passwordReady}
              onClick={() => changePassword.mutate()}
              type="button"
            >
              {changePassword.isPending ? 'Saving...' : 'Change password'}
            </Button>
            <Link className="student-settings__forgot" to="/forgot-password">Forgot password?</Link>
          </CardContent>
        </Card>

        <div className="student-settings__delete">
          {!deletingConfirm ? (
            <button
              className="student-settings__delete-trigger"
              onClick={() => setDeletingConfirm(true)}
              type="button"
            >
              Delete my account
            </button>
          ) : (
            <div className="app-panel-stack">
              <p className="student-settings__hint">
                This permanently removes your progress and account. You can sign up again later, but this history will be gone.
              </p>
              {deleteAccount.error ? (
                <div className="app-form-note">
                  {extractErrorMessage(deleteAccount.error, 'Could not delete account.')}
                </div>
              ) : null}
              <div className="app-action-row">
                <Button onClick={() => setDeletingConfirm(false)} type="button" variant="secondary">
                  Cancel
                </Button>
                <Button
                  disabled={deleteAccount.isPending}
                  onClick={() => deleteAccount.mutate()}
                  type="button"
                  variant="destructive"
                >
                  {deleteAccount.isPending ? 'Deleting...' : 'Delete permanently'}
                </Button>
              </div>
            </div>
          )}
        </div>
    </div>
  );
}
