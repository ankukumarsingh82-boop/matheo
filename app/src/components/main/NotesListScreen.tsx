import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookMarked, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { fetchPatterns, fetchWrongNotes, fetchWrongNotesStats } from '../../lib/queries';
import MathText from '../MathText';
import WrongNoteDetailModal from '../WrongNoteDetailModal';
import RegisterWrongNoteModal from '../RegisterWrongNoteModal';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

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

  const units = useMemo(() => Array.from(new Set((notes.data ?? []).map((note) => note.unit))).slice(0, 5), [notes.data]);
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

  return (
    <AppScaffold className="app-notes-screen" footer={<TabBar />}>
      <div className="stitch-page stitch-notes-page">
        <header className="stitch-page-header">
          <h1>Notes</h1>
          <p>Review saved mistakes and patterns.</p>
        </header>

        <div className="stitch-stats-grid stitch-stats-grid--4">
          <StatCard label="Total" value={`${stats.data?.total ?? 0}`} />
          <StatCard label="Analyzed" value={`${stats.data?.analyzed ?? 0}`} />
          <StatCard label="Mastered" tone="accent" value={`${stats.data?.mastered ?? 0}`} />
          <StatCard label="Redo" value={`${Math.round(stats.data?.retryAccuracy ?? 0)}%`} />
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

            <button className="stitch-upload-card" onClick={() => setUploadOpen(true)} type="button">
              <div className="stitch-upload-card__icon">
                <Plus size={18} />
              </div>
              <div className="stitch-upload-card__title">Add Note</div>
              <div className="stitch-upload-card__copy">Manual, photo, or PDF.</div>
            </button>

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
            {notes.data && notes.data.length > 0 ? notes.data.map((note, index) => (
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

                <div className="stitch-note-card__solution">
                  <span>{note.insight}</span>
                </div>

                <div className="stitch-note-card__footer">
                  <span>{note.diff}</span>
                  <span>Open</span>
                </div>
              </button>
            )) : (
              <div className="stitch-empty-inline stitch-empty-inline--card">No notes yet. Capture one to begin.</div>
            )}
          </div>
        </div>
      </div>

      <RegisterWrongNoteModal initialMode="manual" onClose={() => setUploadOpen(false)} open={uploadOpen} />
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
