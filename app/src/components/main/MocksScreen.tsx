import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BookOpenCheck, CalendarDays, ClipboardList, TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { generateChapterTest, generateWeeklyAssessment, type MathHelperAssessmentResponse } from '../../lib/mathHelper';
import { fetchExamResults, fetchMockSummary, fetchTrajectory } from '../../lib/queries';
import { post } from '../../lib/api';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';

const examTypes = [
  { kind: 'recommended', title: 'AI Diagnostic', subtitle: '30-minute baseline reset.', cta: 'Start' },
  { kind: 'mini', title: 'Mini per unit', subtitle: 'One unit, one focus.', cta: 'Open' },
  { kind: 'wrong-redo', title: 'Wrong-note redo', subtitle: 'Rework past misses only.', cta: 'Review' },
  { kind: 'real', title: 'Board Sim', subtitle: 'Full timed simulation.', cta: 'Begin' },
] as const;

function gradeBand(n: number | null) {
  if (n == null) return '—';
  const band = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D', 'E'];
  return band[Math.max(1, Math.min(8, n))] ?? '—';
}

export function MocksScreen() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [generatedAssessment, setGeneratedAssessment] = useState<MathHelperAssessmentResponse | null>(null);

  const summary = useQuery({ queryKey: ['mock-summary'], queryFn: fetchMockSummary });
  const trajectory = useQuery({ queryKey: ['traj'], queryFn: fetchTrajectory });
  const results = useQuery({ queryKey: ['exam-results'], queryFn: fetchExamResults });

  const weeklyTest = useMutation({
    mutationFn: () => generateWeeklyAssessment({}),
    onSuccess: (assessment) => {
      setGeneratedAssessment(assessment);
      setMessage(null);
    },
    onError: (error: any) => {
      setMessage(`Could not generate weekly test: ${error?.response?.data?.message ?? 'backend error'}`);
    },
  });

  const chapterTest = useMutation({
    mutationFn: ({ classLevel, chapter }: { classLevel: number; chapter: string }) =>
      generateChapterTest({ classLevel, chapter }),
    onSuccess: (assessment) => {
      setGeneratedAssessment(assessment);
      setMessage(null);
    },
    onError: (error: any) => {
      setMessage(`Could not generate chapter test: ${error?.response?.data?.message ?? 'backend error'}`);
    },
  });

  const growth = useMemo(() => {
    const rows = trajectory.data ?? [];
    if (rows.length < 2) return null;
    return rows[rows.length - 1].score - rows[0].score;
  }, [trajectory.data]);

  async function startExam(kind: string) {
    if (busy) return;
    setBusy(kind);
    setMessage(null);

    try {
      const path = kind === 'recommended' ? '/mock-exams/recommended/start' : `/mock-exams/types/${kind}/start`;
      const result = await post<{ resultId: string | null; name: string; totalMinutes: number; problems: any[] }>(path, {});
      if (!result.resultId || result.problems.length === 0) {
        setMessage('No questions are available for this exam yet. Try another mode.');
        return;
      }
      navigate(`/app/mocks/play/${result.resultId}`, { state: result });
    } catch (error: any) {
      setMessage(`Could not start: ${error?.response?.data?.message ?? 'backend error'}`);
    } finally {
      setBusy(null);
    }
  }

  function startChapterTest() {
    const classInput = window.prompt('Class level for the chapter test', '10');
    if (!classInput) return;
    const classLevel = Number(classInput);
    if (!Number.isInteger(classLevel) || classLevel < 7 || classLevel > 12) {
      setMessage('Enter a class level from 7 to 12.');
      return;
    }

    const chapter = window.prompt('Chapter name or chapter code');
    if (!chapter?.trim()) return;
    chapterTest.mutate({ classLevel, chapter: chapter.trim() });
  }

  const chartRows = trajectory.data ?? [];
  const chartPath = useMemo(() => {
    if (chartRows.length === 0) return { path: '', points: [] as Array<[number, number, string]> };

    const width = 540;
    const height = 180;
    const paddingX = 26;
    const paddingY = 24;
    const min = 40;
    const max = 100;

    const points = chartRows.map((item, index) => {
      const x = paddingX + ((width - paddingX * 2) * index) / Math.max(1, chartRows.length - 1);
      const y = height - paddingY - ((Math.max(min, Math.min(max, item.score)) - min) / (max - min)) * (height - paddingY * 2);
      return [x, y, item.name] as [number, number, string];
    });

    const path = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
    return { path, points };
  }, [chartRows]);

  return (
    <AppScaffold footer={<TabBar />}>
      <div className="stitch-page stitch-mocks-page">
        <header className="stitch-page-header stitch-mocks-header">
          <div>
            <h1>Mocks</h1>
            <p>Diagnose, then simulate.</p>
          </div>

          <div className="stitch-band-card stitch-mocks-header__stats">
            <div>
              <span>Latest Band</span>
              <strong>{gradeBand(summary.data?.expectedGrade ?? null)}</strong>
            </div>
            <div>
              <span>Attempts</span>
              <strong>{summary.data?.attemptCount ?? 0}</strong>
            </div>
          </div>
        </header>

        <div className="stitch-mocks-grid">
          <section className="stitch-surface-card stitch-mock-brief">
            <div className="stitch-card-title">
              <TrendingUp size={18} />
              <h2>Brief</h2>
            </div>
            <p className="stitch-mock-brief__body">
              {summary.data?.lastScore != null
                ? `Latest score ${summary.data.lastScore}. The next gain comes from cleaner review loops.`
                : 'Run one diagnostic to set a baseline.'}
            </p>
            <div className="stitch-mock-brief__callout">
              <span>Recommendation</span>
              <p>
                {summary.data?.bestScore != null
                  ? `Do short wrong-note redo blocks before chasing past ${summary.data.bestScore}.`
                  : 'Start with the AI diagnostic.'}
              </p>
            </div>
          </section>

          <section className="stitch-surface-card stitch-trajectory-card">
            <div className="stitch-card-title stitch-card-title--spread">
              <h2>Trajectory</h2>
              {growth != null ? <span className="stitch-pill stitch-pill--accent">{`${growth >= 0 ? '+' : ''}${growth}% Growth`}</span> : null}
            </div>
            {chartRows.length > 0 ? (
              <svg className="stitch-trajectory-chart" viewBox="0 0 540 180">
                {[50, 75, 100].map((value) => {
                  const y = 180 - 24 - ((value - 40) / 60) * (180 - 48);
                  return (
                    <g key={value}>
                      <line x1="26" x2="514" y1={y} y2={y} stroke="rgba(15, 23, 42, 0.12)" strokeDasharray="4 5" />
                      <text x="0" y={y + 4}>{value}</text>
                    </g>
                  );
                })}
                <path d={chartPath.path} fill="none" stroke="var(--stitch-accent)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" />
                {chartPath.points.map(([x, y, label], index) => (
                  <g key={`${label}-${index}`}>
                    <circle cx={x} cy={y} fill="#fff" r="8" stroke="var(--stitch-accent)" strokeWidth="4" />
                    <text x={x} y="172">{label}</text>
                  </g>
                ))}
              </svg>
            ) : (
              <div className="stitch-empty-inline">Complete a mock to unlock the trajectory.</div>
            )}
          </section>

          <section className="stitch-surface-card stitch-results-card">
            <div className="stitch-card-title">
              <ClipboardList size={18} />
              <h2>Results</h2>
            </div>
            <div className="stitch-results-list">
              {results.data && results.data.length > 0 ? results.data.slice(0, 3).map((result) => (
                <button
                  key={result.id}
                  className="stitch-results-row"
                  onClick={() => navigate(`/app/mocks/result/${result.id}`)}
                  type="button"
                >
                  <div>
                    <strong>{result.name}</strong>
                    <span>{`${result.date} · ${result.time}`}</span>
                  </div>
                  <div className="stitch-results-row__score">
                    <strong>{`${result.score}%`}</strong>
                    <span>{`${result.percentile}th PR`}</span>
                  </div>
                </button>
              )) : <div className="stitch-empty-inline">No mock results yet.</div>}
            </div>
          </section>

          <section className="stitch-launchpad">
            <div className="stitch-launchpad__label">Launchpad</div>
            <div className="stitch-launchpad__grid">
              <button
                className="stitch-launch-card"
                disabled={weeklyTest.isPending || chapterTest.isPending}
                onClick={() => weeklyTest.mutate()}
                type="button"
              >
                <div className="stitch-launch-card__title">
                  <CalendarDays size={18} />
                  {weeklyTest.isPending ? 'Preparing...' : 'Weekly Test'}
                </div>
                <div className="stitch-launch-card__copy">Adaptive mixed practice from recent weak areas.</div>
                <div className="stitch-launch-card__cta">Generate →</div>
              </button>

              <button
                className="stitch-launch-card"
                disabled={weeklyTest.isPending || chapterTest.isPending}
                onClick={startChapterTest}
                type="button"
              >
                <div className="stitch-launch-card__title">
                  <BookOpenCheck size={18} />
                  {chapterTest.isPending ? 'Preparing...' : 'Chapter-wise Test'}
                </div>
                <div className="stitch-launch-card__copy">Full chapter paper with MCQ and descriptive questions.</div>
                <div className="stitch-launch-card__cta">Generate →</div>
              </button>

              {examTypes.map((type) => (
                <button
                  key={type.kind}
                  className="stitch-launch-card"
                  onClick={() => startExam(type.kind)}
                  type="button"
                >
                  <div className="stitch-launch-card__title">{busy === type.kind ? 'Preparing...' : type.title}</div>
                  <div className="stitch-launch-card__copy">{type.subtitle}</div>
                  <div className="stitch-launch-card__cta">{`${type.cta} →`}</div>
                </button>
              ))}
            </div>

            {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
          </section>

          {generatedAssessment ? <GeneratedAssessmentPanel assessment={generatedAssessment} /> : null}
        </div>
      </div>
    </AppScaffold>
  );
}

function GeneratedAssessmentPanel({ assessment }: { assessment: MathHelperAssessmentResponse }) {
  return (
    <section className="stitch-surface-card" style={{ display: 'grid', gap: 16 }}>
      <div className="stitch-card-title stitch-card-title--spread">
        <div>
          <h2>{assessment.title}</h2>
          <div className="stitch-inline-note">
            {`${assessment.questionCount} questions · ${assessment.durationMinutes} min`}
          </div>
        </div>
        <span className="stitch-pill stitch-pill--accent">Generated</span>
      </div>

      <div style={{ display: 'grid', gap: 12 }}>
        {assessment.questions.map((question, index) => (
          <article
            key={question.questionId || `${question.body}-${index}`}
            style={{
              border: '1px solid var(--stitch-line, rgba(26, 36, 54, 0.12))',
              borderRadius: 18,
              padding: 16,
              background: 'rgba(255,255,255,0.72)',
            }}
          >
            <div className="stitch-inline-note">
              {`Q${index + 1} · ${question.questionType} · ${question.difficultyTag ?? `Level ${question.difficultyLevel}`}`}
            </div>
            <p style={{ color: 'var(--stitch-ink, #1a2436)', lineHeight: 1.6, margin: '8px 0 0' }}>{question.body}</p>
            {question.options?.length ? (
              <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                {question.options.map((option) => (
                  <div key={option} className="stitch-inline-note">{option}</div>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
