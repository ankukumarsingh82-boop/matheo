import { useState } from 'react';
import { Progress } from '@/components/ui/progress';
import type { ConceptRow } from '../../../lib/queries';

function trendArrow(trend: string) {
  if (trend === 'UP' || trend === 'IMPROVING') return '↑';
  if (trend === 'DOWN' || trend === 'DECLINING') return '↓';
  return '→';
}

function ConceptBand({
  title,
  concepts,
  defaultOpen,
}: {
  title: string;
  concepts: ConceptRow[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen ?? true);

  if (!concepts.length) return null;

  return (
    <div className="teacher-stack">
      <button
        className="teacher-analytics-band-toggle"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <strong>{title}</strong>
        <span className="teacher-muted">{concepts.length} concept{concepts.length === 1 ? '' : 's'}</span>
      </button>
      {open ? (
        <div className="teacher-analytics-list">
          {concepts.map((concept) => (
            <div className="teacher-progress-stack" key={concept.conceptId}>
              <div className="teacher-progress-row">
                <span className="teacher-progress-label teacher-truncate">
                  {concept.name} {trendArrow(concept.trend)}
                </span>
                <span className="teacher-progress-value">{Math.round(concept.masteryScore)}%</span>
              </div>
              <Progress value={Math.min(100, Math.round(concept.masteryScore))} />
              <span className="teacher-muted" style={{ fontSize: 12 }}>
                {concept.evidenceCount} evidence point{concept.evidenceCount === 1 ? '' : 's'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function ConceptMasterySpectrum({
  concepts,
}: {
  concepts: {
    needsWork: ConceptRow[];
    developing: ConceptRow[];
    strong: ConceptRow[];
  };
}) {
  const total = concepts.needsWork.length + concepts.developing.length + concepts.strong.length;

  if (!total) {
    return <div className="teacher-empty">No concept mastery data yet.</div>;
  }

  return (
    <div className="teacher-stack">
      <ConceptBand title="Needs work" concepts={concepts.needsWork} defaultOpen />
      <ConceptBand title="Developing" concepts={concepts.developing} defaultOpen />
      <ConceptBand title="Strong" concepts={concepts.strong} defaultOpen={false} />
    </div>
  );
}
