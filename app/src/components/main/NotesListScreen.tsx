import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookMarked, Plus, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  fetchPatterns,
  fetchWrongNotes,
  fetchWrongNotesStats,
} from '../../lib/queries';
import MathText from '../MathText';
import WrongNoteDetailModal from '../WrongNoteDetailModal';
import { UploadProblemModal } from './UploadProblemModal';
import {
  AppScaffold,
  AppTopBar,
  EmptyState,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

export function NotesListScreen() {
  const navigate = useNavigate();
  const [unitFilter, setUnitFilter] = useState<string | undefined>(undefined);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const stats = useQuery({ queryKey: ['wn-stats'], queryFn: fetchWrongNotesStats });
  const notes = useQuery({
    queryKey: ['wn-list', unitFilter],
    queryFn: () => fetchWrongNotes(unitFilter ? { unitName: unitFilter } : undefined),
  });
  const patterns = useQuery({ queryKey: ['patterns'], queryFn: fetchPatterns });

  const units = useMemo(() => Array.from(new Set((notes.data ?? []).map((note) => note.unit))).slice(0, 6), [notes.data]);

  return (
    <AppScaffold className="app-notes-screen" footer={<TabBar />}>
      <AppTopBar contextIcon={<BookMarked size={12} />} contextLabel="Wrong-note library" />

      <PageIntro
        title="Notes"
        description="Every wrong attempt can become a tagged note, a review reminder, and a future practice prompt."
      />

      <div className="app-grid-2">
        <MetricPanel label="Total" meta="all saved notes" value={`${stats.data?.total ?? 0}`} />
        <MetricPanel label="Analyzed" meta="AI reviewed" value={`${stats.data?.analyzed ?? 0}`} />
        <MetricPanel label="Mastered" meta="closed loops" value={`${stats.data?.mastered ?? 0}`} />
        <MetricPanel label="Redo accuracy" meta="latest retries" value={`${Math.round(stats.data?.retryAccuracy ?? 0)}%`} />
      </div>

      {patterns.data && patterns.data.length > 0 ? (
        <div className="app-insight">
          <div className="app-insight__icon">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="app-insight__eyebrow">Pattern detected</div>
            <div className="app-insight__text">{`${patterns.data[0].title} · ${patterns.data[0].desc}`}</div>
          </div>
        </div>
      ) : null}

      <SectionHeading meta={`${notes.data?.length ?? 0} notes`} title="Filter by unit" />
      <div className="app-chip-row">
        <Button size="default" variant={unitFilter ? 'secondary' : 'default'} onClick={() => setUnitFilter(undefined)}>
          All units
        </Button>
        {units.map((unit) => (
          <Button
            key={unit}
            size="default"
            variant={unitFilter === unit ? 'default' : 'secondary'}
            onClick={() => setUnitFilter(unit)}
          >
            {unit}
          </Button>
        ))}
      </div>

      <SectionHeading meta={unitFilter ?? 'Everything'} title="Captured notes" />
      {notes.isLoading ? (
        <EmptyState description="Loading your uploaded and generated notes." title="Building the library" />
      ) : notes.data && notes.data.length > 0 ? (
        <div className="app-note-grid">
          {notes.data.map((note) => (
            <Card
              key={note.id}
              className="app-note-card"
              onClick={() => setSelectedNoteId(note.id)}
            >
              <CardContent className="app-note-card__content">
                <div className="app-note-card__meta">{(note.problem || note.unit).replace(/Class\s+(\d+)/g, 'Class $1')}</div>
                <div className="app-note-card__body">
                  <MathText text={note.problemBody || note.insight} />
                </div>
                <div className="app-note-card__footer">
                  <Badge
                    variant={
                      note.status === 'MASTERED'
                        ? 'success'
                        : note.status === 'ANALYZING'
                          ? 'default'
                          : 'warning'
                    }
                  >
                    {note.status}
                  </Badge>
                  <span className="app-inline-metric">{note.diff}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          action={
            <Button onClick={() => setUploadOpen(true)} size="sm" variant="subtle">
              Add one
            </Button>
          }
          description="Solve a question or upload a sheet to start building this review shelf."
          title="No wrong notes yet"
        />
      )}

      <div className="app-fab" onClick={() => setUploadOpen(true)}>
        <Plus size={24} />
      </div>
      <UploadProblemModal onClose={() => setUploadOpen(false)} open={uploadOpen} />
      <WrongNoteDetailModal
        noteId={selectedNoteId}
        onClose={() => setSelectedNoteId(null)}
        onPracticeSimilar={(problemId) => {
          const note = notes.data?.find((item) => item.id === selectedNoteId);
          if (note?.chapterCode) {
            navigate(`/app/learn/${note.chapterCode}?problemId=${problemId}`);
            return;
          }
          navigate('/app/learn');
        }}
      />
    </AppScaffold>
  );
}
