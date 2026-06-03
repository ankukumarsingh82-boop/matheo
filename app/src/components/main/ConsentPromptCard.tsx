import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { post } from '../../lib/api';
import { track } from '../../lib/analytics';
import { fetchConsents, isConsentActive, type ConsentKind } from '../../lib/consents';

type ConsentPromptCardProps = {
  kind: ConsentKind;
  title: string;
  description: string;
  allowLabel: string;
  placement: string;
  snoozeDays?: number;
  visible?: boolean;
};

function snoozeKey(kind: ConsentKind) {
  return `mathema.consent.snooze.${kind.toLowerCase()}`;
}

function readSnooze(kind: ConsentKind) {
  try {
    const raw = localStorage.getItem(snoozeKey(kind));
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSnooze(kind: ConsentKind, until: number) {
  try {
    localStorage.setItem(snoozeKey(kind), String(until));
  } catch {
    return;
  }
}

function clearSnooze(kind: ConsentKind) {
  try {
    localStorage.removeItem(snoozeKey(kind));
  } catch {
    return;
  }
}

export function ConsentPromptCard({
  kind,
  title,
  description,
  allowLabel,
  placement,
  snoozeDays = 3,
  visible = true,
}: ConsentPromptCardProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const consents = useQuery({ queryKey: ['consents'], queryFn: fetchConsents });
  const [snoozedUntil, setSnoozedUntil] = useState(() => readSnooze(kind));

  const grant = useMutation({
    mutationFn: () => post(`/privacy/consents/${kind.toLowerCase()}`, {}),
    onSuccess: async () => {
      clearSnooze(kind);
      setSnoozedUntil(0);
      track('consent.prompt.accept', { kind, placement });
      await qc.invalidateQueries({ queryKey: ['consents'] });
    },
  });

  if (!visible || consents.isLoading) {
    return null;
  }

  if (isConsentActive(consents.data, kind)) {
    return null;
  }

  if (snoozedUntil > Date.now()) {
    return null;
  }

  return (
    <Card>
      <CardContent className="app-panel-stack">
        <div className="app-setting-row">
          <div className="app-setting-row__body">
            <div className="app-setting-row__title">
              {title}
              <Badge style={{ marginLeft: 8 }} variant="chip">Optional</Badge>
            </div>
            <div className="app-setting-row__description">{description}</div>
          </div>
          <div className="app-note-preview__icon">
            <ShieldCheck size={18} />
          </div>
        </div>

        <div className="app-action-grid">
          <Button disabled={grant.isPending} onClick={() => grant.mutate()} variant="default">
            {grant.isPending ? 'Saving...' : allowLabel}
          </Button>
          <Button
            onClick={() => {
              const until = Date.now() + snoozeDays * 86400000;
              writeSnooze(kind, until);
              setSnoozedUntil(until);
              track('consent.prompt.snooze', { kind, placement, snoozeDays });
            }}
            variant="secondary"
          >
            Ask later
          </Button>
          <Button
            onClick={() => {
              track('consent.prompt.settings', { kind, placement });
              navigate('/app/me/settings');
            }}
            variant="ghost"
          >
            Manage
            <ArrowRight size={14} />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
