import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, ClipboardList, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  fetchConceptLessons,
  fetchExamResults,
  fetchMockSummary,
  fetchTrajectory,
  type NcertClass,
} from '../../lib/queries';
import {
  generateChapterTest,
  generateWeeklyAssessment,
  type MathHelperAssessmentResponse,
} from '../../lib/mathHelper';
import { post } from '../../lib/api';
import {
  AppScaffold,
  AppTopBar,
  EmptyState,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

const examTypes = [
  { kind: 'recommended', title: 'AI diagnostic', subtitle: '30 questions · ~100 min', tag: 'Personalised', tint: 'var(--app-primary-soft)' },
  { kind: 'mini', title: 'Mini per unit', subtitle: '10 questions · 25 min', tag: 'Quick', tint: 'rgba(15, 99, 83, 0.08)' },
  { kind: 'wrong-redo', title: 'Wrong-note redo', subtitle: '15 questions · 40 min', tag: 'Review', tint: 'var(--app-accent-soft)' },
  { kind: 'real', title: 'Board sim', subtitle: '30 questions · 100 min', tag: 'Exam-day', tint: 'rgba(20, 32, 28, 0.06)' },
] as const;

const classOrder: NcertClass[] = ['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'];

function gradeBand(n: number | null) {
  if (n == null) return '—';
  const band = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D', 'E'];
  return band[Math.max(1, Math.min(8, n))] ?? '—';
}

export function MocksScreen() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [classLevel, setClassLevel] = useState<NcertClass>('CLASS_10');
  const [chapter, setChapter] = useState('');
  const [questionCount] = useState(10);
  const [assessment, setAssessment] = useState<MathHelperAssessmentResponse | null>(null);

  const summary = useQuery({ queryKey: ['mock-summary'], queryFn: fetchMockSummary });
  const trajectory = useQuery({ queryKey: ['traj'], queryFn: fetchTrajectory });
  const results = useQuery({ queryKey: ['exam-results'], queryFn: fetchExamResults });
  const chapters = useQuery({
    queryKey: ['concept-lessons', classLevel],
    queryFn: () => fetchConceptLessons(classLevel),
  });

  const weeklyAssessment = useMutation({
    mutationFn: () => generateWeeklyAssessment({ questionCount }),
    onSuccess: (data) => {
      setAssessment(data);
      setMessage(null);
    },
    onError: (error: any) => setMessage(`Could not generate weekly assessment: ${error?.response?.data?.error?.message ?? 'backend error'}`),
  });

  const chapterAssessment = useMutation({
    mutationFn: () =>
      generateChapterTest({
        chapter: chapter.trim().startsWith('NCERT-') ? undefined : chapter.trim(),
        chapterCode: chapter.trim().startsWith('NCERT-') ? chapter.trim() : undefined,
        classLevel: Number(classLevel.replace('CLASS_', '')),
        questionCount,
      }),
    onSuccess: (data) => {
      setAssessment(data);
      setMessage(null);
    },
    onError: (error: any) => setMessage(`Could not generate chapter test: ${error?.response?.data?.error?.message ?? 'backend error'}`),
  });

  const assessmentBusy = weeklyAssessment.isPending || chapterAssessment.isPending;
  const chartPoints = useMemo(() => {
    const data = trajectory.data ?? [];
    if (data.length === 0) return { area: '', path: '', points: [] as Array<[number, number, string]>, targetY: 32 };

    const width = 320;
    const height = 112;
    const padding = 18;
    const max = 100;
    const min = 40;
    const points = data.map((item, index) => {
      const x = padding + ((width - 2 * padding) * index) / Math.max(1, data.length - 1);
      const y = height - padding - ((Math.max(min, Math.min(max, item.score)) - min) / (max - min)) * (height - 2 * padding);
      return [x, y, item.name] as [number, number, string];
    });

    const path = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
    const area = points.length ? `${path} L ${points[points.length - 1][0]} ${height - padding} L ${padding} ${height - padding} Z` : '';
    const targetY = height - padding - ((85 - min) / (max - min)) * (height - 2 * padding);

    return { area, path, points, targetY };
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

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<ClipboardList size={12} />} contextLabel="Mock lab" />

      <PageIntro
        title="Mocks"
        description="Use mocks as pressure with purpose: diagnose, rehearse weak chapters, and check whether your revision is actually turning into score movement."
      />

      <div className="app-mocks-shell">
        <div className="app-mocks-main">
          <Card className="app-mocks-hero">
            <CardContent className="app-panel-stack">
              <div className="app-mocks-hero__row">
                <div className="app-mocks-hero__copy">
                  <span className="app-inline-metric">Pressure lab</span>
                  <h2 className="app-mocks-hero__title">Diagnose, then simulate.</h2>
                  <p className="app-mocks-hero__description">
                    The best mock setup is the one that tells you what to do after the timer ends, not just how many marks you missed.
                  </p>
                </div>
                <div className="app-mocks-hero__stats">
                  <div className="app-mocks-hero__stat">
                    <span className="app-inline-metric">Latest band</span>
                    <strong>{gradeBand(summary.data?.expectedGrade ?? null)}</strong>
                  </div>
                  <div className="app-mocks-hero__stat">
                    <span className="app-inline-metric">Attempts</span>
                    <strong>{summary.data?.attemptCount ?? 0}</strong>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="app-grid-2">
            <MetricPanel
              label="Best score"
              meta={summary.data?.improvementSinceFirst ? `${summary.data.improvementSinceFirst > 0 ? '+' : ''}${summary.data.improvementSinceFirst} since first` : 'Personal best'}
              value={summary.data?.bestScore != null ? `${summary.data.bestScore}` : '—'}
            />
            <MetricPanel
              label="Latest band"
              meta={summary.data?.lastScore != null ? `score ${summary.data.lastScore}` : 'Take a mock'}
              value={gradeBand(summary.data?.expectedGrade ?? null)}
            />
            <MetricPanel
              label="Average"
              meta={summary.data?.scoreDelta != null ? `${summary.data.scoreDelta > 0 ? '+' : ''}${summary.data.scoreDelta} vs prev` : 'Last ten exams'}
              value={summary.data?.avgScore != null ? `${summary.data.avgScore}` : '—'}
            />
            <MetricPanel label="Taken" meta="all attempts" value={`${summary.data?.attemptCount ?? 0}`} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Score trajectory</CardTitle>
              <CardDescription>Recent exam shape and your 85-point target line.</CardDescription>
            </CardHeader>
            <CardContent>
              {trajectory.data && trajectory.data.length > 0 ? (
                <svg className="app-chart" viewBox="0 0 320 112">
                  {[40, 60, 80, 100].map((value) => {
                    const y = 112 - 18 - ((value - 40) / 60) * (112 - 36);
                    return (
                      <g key={value}>
                        <line x1="18" x2="302" y1={y} y2={y} stroke="rgba(44, 59, 55, 0.12)" strokeDasharray="3 4" />
                        <text className="app-sparkline-label" fill="var(--app-text-muted)" textAnchor="end" x="14" y={y + 3}>
                          {value}
                        </text>
                      </g>
                    );
                  })}
                  <line x1="18" x2="302" y1={chartPoints.targetY} y2={chartPoints.targetY} stroke="var(--app-accent)" strokeDasharray="4 4" />
                  <path d={chartPoints.area} fill="rgba(15, 99, 83, 0.12)" />
                  <path d={chartPoints.path} fill="none" stroke="var(--app-primary)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
                  {chartPoints.points.map(([x, y, label], index) => (
                    <g key={`${label}-${index}`}>
                      <circle cx={x} cy={y} fill={index === chartPoints.points.length - 1 ? 'var(--app-primary)' : '#fff'} r={index === chartPoints.points.length - 1 ? 4.5 : 3.2} stroke="var(--app-primary)" strokeWidth="2" />
                      <text className="app-sparkline-label" fill="var(--app-text-muted)" textAnchor="middle" x={x} y="108">
                        {label}
                      </text>
                    </g>
                  ))}
                </svg>
              ) : (
                <EmptyState description="Complete your first mock to unlock a score trend line." title="No exams yet" />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="start anytime" title="Take a mock" />
              <div className="app-mock-grid">
                {examTypes.map((type) => (
                  <button
                    key={type.kind}
                    className="app-mock-launch"
                    onClick={() => startExam(type.kind)}
                    style={{ background: type.tint, opacity: busy === type.kind ? 0.65 : 1 }}
                    type="button"
                  >
                    <div className="app-mock-launch__tag">{type.tag}</div>
                    <div className="app-mock-launch__title">{busy === type.kind ? 'Preparing...' : type.title}</div>
                    <div className="app-mock-launch__subtitle">{type.subtitle}</div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="app-mocks-builder-grid">
            <Card>
              <CardContent className="app-panel-stack">
                <div className="app-section-heading">
                  <h3 className="app-section-heading__title">Weekly check</h3>
                  <Badge variant="default">{`${questionCount} questions`}</Badge>
                </div>
                <div className="app-form-note">Pull a balanced set from your weak zones and recent study patterns.</div>
                <Button disabled={assessmentBusy} onClick={() => weeklyAssessment.mutate()} variant="subtle">
                  {weeklyAssessment.isPending ? 'Building...' : 'Generate weekly assessment'}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="app-panel-stack">
                <div className="app-section-heading">
                  <h3 className="app-section-heading__title">Chapter test</h3>
                  <Badge variant="accent">Focus mode</Badge>
                </div>
                <div className="app-field-grid">
                  <div className="app-field">
                    <label className="app-field__label">Class</label>
                    <div className="app-select-wrap">
                      <select
                        className="app-select"
                        onChange={(event) => {
                          setClassLevel(event.target.value as NcertClass);
                          setChapter('');
                        }}
                        value={classLevel}
                      >
                        {classOrder.map((currentClass) => (
                          <option key={currentClass} value={currentClass}>
                            {currentClass.replace('CLASS_', 'Class ')}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="app-select-icon" size={16} />
                    </div>
                  </div>
                  <div className="app-field">
                    <label className="app-field__label">Chapter</label>
                    <div className="app-select-wrap">
                      <select
                        className="app-select"
                        disabled={chapters.isLoading}
                        onChange={(event) => setChapter(event.target.value)}
                        value={chapter}
                      >
                        <option value="">
                          {chapters.isLoading ? 'Loading...' : chapters.data?.length ? 'Pick a chapter' : 'No chapters'}
                        </option>
                        {(chapters.data ?? []).map((item) => (
                          <option key={item.chapterCode} value={item.chapterCode}>
                            {`${item.chapterNumber}. ${item.title}`}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="app-select-icon" size={16} />
                    </div>
                  </div>
                </div>
                <Button disabled={assessmentBusy || !chapter} onClick={() => chapterAssessment.mutate()} variant="secondary">
                  {chapterAssessment.isPending ? 'Building...' : 'Generate chapter test'}
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="app-mocks-side">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Mock brief</div>
            <div className="app-mentor-card__quote">
              {summary.data?.lastScore != null
                ? `“Your latest mock landed at ${summary.data.lastScore}. The point is not just to beat it, but to understand where the next jump comes from.”`
                : '“Run one diagnostic to give the system something real to optimise against.”'}
            </div>
            <div className="app-mentor-card__meta">
              {summary.data?.bestScore != null
                ? `Best score so far: ${summary.data.bestScore}. Keep the mocks tied to chapter recovery so the gains stick.`
                : 'Once you complete a mock, this lane will start surfacing score patterns and timing advice.'}
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="pressure cues" title="Mock strategy" />
              <div className="app-focus-list">
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-primary)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Start diagnostic</div>
                    <div className="app-focus-item__meta">Use the AI diagnostic when you need the system to decide what should be tested first.</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-accent)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Run chapter pressure</div>
                    <div className="app-focus-item__meta">Use chapter tests to confirm that revision actually improved performance.</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-success)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Redo the misses</div>
                    <div className="app-focus-item__meta">Wrong-note redo mocks close the loop fastest when score gains stall.</div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {message ? (
            <Card>
              <CardContent>
                <div className="app-form-note">{message}</div>
              </CardContent>
            </Card>
          ) : null}

          {assessment ? (
            <Card>
              <CardContent className="app-panel-stack">
                <SectionHeading meta={`${assessment.durationMinutes} min`} title={assessment.title} />
                <div className="app-compact-list">
                  {assessment.questions.slice(0, 4).map((question, index) => (
                    <div key={question.questionId ?? index} className="app-mock-preview-row">
                      <div className="app-mock-preview-row__meta">
                        <Badge variant="secondary">{`Q${index + 1}`}</Badge>
                        <span className="app-inline-metric">{`L${question.difficultyLevel}/5`}</span>
                      </div>
                      <div className="app-form-note" style={{ color: 'var(--app-text)' }}>{question.body}</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${results.data?.length ?? 0} total`} title="Recent results" />
              {results.data && results.data.length > 0 ? (
                <div className="app-link-list">
                  {results.data.slice(0, 3).map((result) => (
                    <Card key={result.id} className="app-link-card" onClick={() => navigate(`/app/mocks/result/${result.id}`)}>
                      <CardContent className="app-link-card__content">
                        <div className="app-link-card__icon">{result.score}</div>
                        <div className="app-link-card__body">
                          <div className="app-link-card__title">{result.name}</div>
                          <div className="app-link-card__description">{`${result.date} · ${gradeBand(result.grade)} · P${result.percentile} · ${result.time}`}</div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <EmptyState description="Mock results will appear here once you finish an exam." title="No results yet" />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
