import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookMarked, Search, SlidersHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { fetchPatterns, fetchWrongNotes, fetchWrongNotesStats } from '../../lib/queries';
import MathText from '../MathText';
import WrongNoteDetailModal from '../WrongNoteDetailModal';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';
import type { WrongNoteCard } from '../../lib/queries';

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function shouldShowInsightPreview(note: WrongNoteCard) {
  return note.noteMode !== 'manual' && note.insight.trim().length > 0;
}

export function NotesListScreen({
  embedded = false,
  classId,
}: {
  embedded?: boolean;
  classId?: string;
}) {
  const navigate = useNavigate();
  const [unitFilter, setUnitFilter] = useState<string | undefined>(undefined);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const stats = useQuery({
    queryKey: ['wn-stats', classId],
    queryFn: () => fetchWrongNotesStats(classId ? { classId } : undefined),
  });
  const notes = useQuery({
    queryKey: ['wn-list', classId],
    queryFn: () => fetchWrongNotes(classId ? { classId } : undefined),
  });
  const patterns = useQuery({ queryKey: ['patterns'], queryFn: fetchPatterns });

  const units = useMemo(
    () => Array.from(new Set((notes.data ?? []).map((note) => note.unit))).slice(0, 5),
    [notes.data],
  );
  const visibleNotes = useMemo(() => {
    if (!unitFilter) return notes.data ?? [];
    return (notes.data ?? []).filter((note) => note.unit === unitFilter);
  }, [notes.data, unitFilter]);
  const focusNotes = useMemo(() => {
    const seen = new Set<string>();
    return (notes.data ?? [])
      .filter((note) => {
        const key = note.unit.trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 2);
  }, [notes.data]);

  const page = (
      <div className="stitch-page stitch-notes-page">
        <header className="stitch-page-header">
          <h1>Notes</h1>
          <p>Review saved mistakes and patterns.</p>
        </header>

        <div className="stitch-stats-grid stitch-stats-grid--4">
          <StatCard label="Total" value={`${stats.data?.total ?? 0}`} />
          <StatCard label="Analyzed" value={`${stats.data?.analyzed ?? 0}`} />
          <StatCard label="Mastered" tone="accent" value={`${stats.data?.mastered ?? 0}`} />
          <StatCard label="Redo" value={`${stats.data?.dueCount ?? 0}`} />
        </div>

        <div className="stitch-filter-row">
          <div className="stitch-chip-row">
            <button
              className={!unitFilter ? 'stitch-filter-chip stitch-filter-chip--active' : 'stitch-filter-chip'}
              onClick={() => setUnitFilter(undefined)}
              type="button"
            >
              All
            </button>
            {units.map((unit) => (
              <button
                key={unit}
                className={unitFilter === unit ? 'stitch-filter-chip stitch-filter-chip--active' : 'stitch-filter-chip'}
                onClick={() => setUnitFilter(unit)}
                type="button"
              >
                {unit}
              </button>
            ))}
          </div>

          <div className="stitch-filter-row__tools">
            <button aria-label="Search notes" type="button">
              <Search size={20} />
            </button>
            <button aria-label="Filter notes" type="button">
              <SlidersHorizontal size={20} />
            </button>
          </div>
        </div>

        <div className="stitch-notes-layout">
          <div className="stitch-notes-layout__aside">
            <section className="stitch-surface-card stitch-pattern-card">
              <div className="stitch-card-title">
                <BookMarked size={18} />
                <h2>Pattern</h2>
              </div>
              <p className="stitch-pattern-card__body">
                {patterns.data?.[0]?.desc ?? 'Recurring slips show up here.'}
              </p>
              {patterns.data?.[0]?.title ? (
                <Badge className="stitch-pattern-card__badge" variant="outline">
                  {patterns.data[0].title}
                </Badge>
              ) : null}
              <button className="stitch-link-button" onClick={() => navigate('/app/report')} type="button">
                Review
              </button>
            </section>

            <section className="stitch-surface-card stitch-focus-card">
              <div className="stitch-focus-card__title">Focus</div>
              <div className="stitch-focus-list">
                {focusNotes.length > 0 ? focusNotes.map((note) => (
                  <div key={note.id} className="stitch-focus-row">
                    <div className="stitch-focus-row__title">{note.unit}</div>
                    <div className="stitch-focus-row__meta">{formatStatusLabel(note.status)}</div>
                  </div>
                )) : <div className="stitch-empty-inline">No focus lanes yet.</div>}
              </div>
            </section>
          </div>

          <div className="stitch-notes-layout__list">
            {visibleNotes.length > 0 ? visibleNotes.map((note, index) => (
              <button
                key={note.id}
                className="stitch-note-card"
                onClick={() => setSelectedNoteId(note.id)}
                type="button"
              >
                <div className="stitch-note-card__meta">
                  <div className="stitch-note-card__badges">
                    <Badge
                      className={`stitch-status-badge stitch-status-badge--${note.status.toLowerCase()}`}
                      variant="secondary"
                    >
                      {formatStatusLabel(note.status)}
                    </Badge>
                    <Badge className="stitch-note-card__unit" variant="outline">
                      {note.unit}
                    </Badge>
                  </div>
                  <span>{index === 0 ? 'Latest' : 'Earlier'}</span>
                </div>

                <div className="stitch-note-card__title">{note.problem || note.unit}</div>
                <div className="stitch-note-card__copy">
                  <MathText text={note.problemBody || note.insight} />
                </div>

                {shouldShowInsightPreview(note) ? (
                  <div className="stitch-note-card__solution">
                    <span>{note.insight}</span>
                  </div>
                ) : null}

                <div className="stitch-note-card__footer">
                  <span>{note.date}</span>
                  <span>Open</span>
                </div>
              </button>
            )) : (
              <div className="stitch-empty-inline stitch-empty-inline--card">No notes yet. Capture one to begin.</div>
            )}
          </div>
        </div>
      </div>
  );

  const modal = <WrongNoteDetailModal noteId={selectedNoteId} onClose={() => setSelectedNoteId(null)} />;

  if (embedded) {
    return (
      <>
        {page}
        {modal}
      </>
    );
  }

  return (
    <AppScaffold className="app-notes-screen" footer={<TabBar />}>
      {page}
      {modal}
    </AppScaffold>
  );
}

function StatCard({ label, tone, value }: { label: string; tone?: 'accent'; value: string }) {
  return (
    <Card className="stitch-surface-card stitch-card-shell stitch-stat-block">
      <CardContent className="stitch-card-shell__content stitch-stat-block__content">
        <span>{label}</span>
        <strong className={tone === 'accent' ? 'stitch-stat-block__value stitch-stat-block__value--accent' : 'stitch-stat-block__value'}>{value}</strong>
      </CardContent>
    </Card>
  );
}
