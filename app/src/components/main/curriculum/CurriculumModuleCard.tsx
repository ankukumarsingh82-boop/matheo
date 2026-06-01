import { ArrowRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type CurriculumModuleCardProps = {
  badge: string;
  cta?: string;
  estimatedMin: number;
  load: number;
  onOpen: () => void;
  progress: number;
  score: string;
  state: 'all' | 'in-progress' | 'completed' | 'needs-review';
  title: string;
};

function formatLoad(load: number) {
  if (load >= 4) return 'High';
  if (load >= 3) return 'Medium';
  return 'Low';
}

function stateLabel(state: CurriculumModuleCardProps['state']) {
  if (state === 'needs-review') return 'Review';
  if (state === 'completed') return 'Done';
  if (state === 'in-progress') return 'Progress';
  return 'Ready';
}

export function CurriculumModuleCard({
  badge,
  cta = 'Continue Module',
  estimatedMin,
  load,
  onOpen,
  progress,
  score,
  state,
  title,
}: CurriculumModuleCardProps) {
  const moduleLabel = badge.split('·').at(-1)?.trim() ?? badge;

  return (
    <Card
      className={cn(
        'stitch-module-card',
        state === 'needs-review' && 'stitch-module-card--review',
        state === 'completed' && 'stitch-module-card--completed',
      )}
      data-state={state}
    >
      <CardContent className="stitch-module-card__content">
        <div className="stitch-module-card__top">
          <h3>{title}</h3>
          <span className="stitch-module-card__badge">{moduleLabel}</span>
        </div>

        <div className="stitch-module-card__body">
          <div className="stitch-module-card__ring" style={{ ['--stitch-progress' as string]: `${progress}%` }}>
            <span>{`${progress}%`}</span>
          </div>
          <div className="stitch-module-card__stats">
            <div>
              <span>Load</span>
              <strong>{formatLoad(load)}</strong>
            </div>
            <div>
              <span>Left</span>
              <strong>{`${estimatedMin}m`}</strong>
            </div>
            <div>
              <span>Status</span>
              <strong>{stateLabel(state)}</strong>
            </div>
            <div>
              <span>Score</span>
              <strong>{score}</strong>
            </div>
          </div>
        </div>

        <div className="stitch-module-card__footer">
          <button className="stitch-link-button" onClick={onOpen} type="button">
            {cta}
            <ArrowRight size={14} />
          </button>
        </div>
      </CardContent>
    </Card>
  );
}
