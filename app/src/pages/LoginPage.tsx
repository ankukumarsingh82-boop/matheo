import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthLanding, AuthLoadingScreen } from '../components/auth/AuthLanding';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import { tokens } from '../lib/api';
import '../styles/auth.css';

export default function LoginPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (ready && user) navigate(getHomePathForRole(user.role), { replace: true });
  }, [ready, user, navigate]);

  if (!ready || (!user && tokens.get())) return <AuthLoadingScreen />;

  return (
    <AuthLanding
      tab="signin"
      onTabChange={(tab) => {
        if (tab === 'signup') navigate('/onboarding');
      }}
      onSignupOtpSent={() => navigate('/onboarding')}
    />
  );
}
