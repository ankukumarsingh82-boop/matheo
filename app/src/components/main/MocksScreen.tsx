import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BookOpenCheck, CalendarDays, ChevronDown, ClipboardList, LibraryBig, TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { AssessmentDifficulty, AssessmentQuestionType } from '../../lib/mathHelper';
import {
  fetchMathHelperChapters,
  fetchCustomQuestionPaper,
  generateChapterTest,
  generateWeeklyAssessment,
} from '../../lib/mathHelper';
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

const classLevels = [7, 8, 9, 10, 11, 12] as const;
const countOptions = [5, 10, 15, 20, 25, 30, 40] as const;

function formatPercentile(value: number | null | undefined) {
  if (value == null || value <= 0) return '—';
  return `${value} percentile`;
}

function presentMockName(name: string) {
  return (
    {
      'AI-tailored Mock': 'AI Diagnostic',
      'Unit Mini Test': 'Mini per unit',
      'Wrong-Redo Exam': 'Wrong-note redo',
      'Full Mock Exam (Grade-wide)': 'Board Sim',
      'Practice (grade pool empty)': 'Practice set',
    }[name] ?? name
  );
}

function shortMockLabel(name: string) {
  const label = presentMockName(name);
  return label.length > 18 ? `${label.slice(0, 17)}…` : label;
}

function ConfigSelect({
  children,
  label,
  onChange,
  value,
  wide,
}: {
  children: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: number | string;
  wide?: boolean;
}) {
  return (
    <label className={wide ? 'stitch-test-config-card__field stitch-test-config-card__field--wide' : 'stitch-test-config-card__field'}>
      <span>{label}</span>
      <div className="stitch-select-wrap">
        <select className="stitch-select" onChange={(event) => onChange(event.target.value)} value={value}>
          {children}
        </select>
        <ChevronDown className="stitch-select__icon" size={16} />
      </div>
    </label>
  );
}

function backendMessage(error: any) {
  const message = error?.response?.data?.error?.message
    ?? error?.response?.data?.message
    ?? error?.message
    ?? 'backend error';
  return typeof message === 'string' ? message.replace(/^Solver failed:\s*/i, '') : message;
}

export function MocksScreen() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [weeklyClassLevel, setWeeklyClassLevel] = useState(10);
  const [weeklyDifficulty, setWeeklyDifficulty] = useState<AssessmentDifficulty>('medium');
  const [weeklyQuestionType, setWeeklyQuestionType] = useState<AssessmentQuestionType>('MCQ');
  const [weeklyQuestionCount, setWeeklyQuestionCount] = useState(10);
  const [chapterClassLevel, setChapterClassLevel] = useState(10);
  const [chapterCode, setChapterCode] = useState('');
  const [chapterDifficulty, setChapterDifficulty] = useState<AssessmentDifficulty>('medium');
  const [chapterQuestionType, setChapterQuestionType] = useState<AssessmentQuestionType>('MCQ');
  const [chapterQuestionCount, setChapterQuestionCount] = useState(10);

  const summary = useQuery({ queryKey: ['mock-summary'], queryFn: fetchMockSummary });
  const trajectory = useQuery({ queryKey: ['traj'], queryFn: fetchTrajectory });
  const results = useQuery({ queryKey: ['exam-results'], queryFn: fetchExamResults });
  const chapters = useQuery({ queryKey: ['math-helper-chapters'], queryFn: fetchMathHelperChapters });
  const customPaper = useQuery({ queryKey: ['custom-question-paper'], queryFn: fetchCustomQuestionPaper });

  const weeklyTest = useMutation({
    mutationFn: () => generateWeeklyAssessment({
      classLevel: weeklyClassLevel,
      difficulty: weeklyDifficulty,
      questionType: weeklyQuestionType,
      questionCount: weeklyQuestionCount,
    }),
    onSuccess: (assessment) => {
      setMessage(null);
      navigate('/app/mocks/generated', { state: { assessment, source: 'weekly' } });
    },
    onError: (error: any) => {
      setMessage(`Could not generate weekly test: ${backendMessage(error)}`);
    },
  });

  const chapterTest = useMutation({
    mutationFn: () => generateChapterTest({
      classLevel: chapterClassLevel,
      chapterCode,
      difficulty: chapterDifficulty,
      questionType: chapterQuestionType,
      questionCount: chapterQuestionCount,
    }),
    onSuccess: (assessment) => {
      setMessage(null);
      navigate('/app/mocks/generated', { state: { assessment, source: 'chapter' } });
    },
    onError: (error: any) => {
      setMessage(`Could not generate chapter test: ${backendMessage(error)}`);
    },
  });

  const growth = useMemo(() => {
    const rows = trajectory.data ?? [];
    if (rows.length < 2) return null;
    return rows[rows.length - 1].score - rows[0].score;
  }, [trajectory.data]);

  const chapterOptions = useMemo(
    () => (chapters.data ?? []).filter((chapter) => chapter.classLevel === chapterClassLevel),
    [chapters.data, chapterClassLevel],
  );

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
      setMessage(`Could not start: ${backendMessage(error)}`);
    } finally {
      setBusy(null);
    }
  }

  function startChapterTest() {
    if (!chapterCode) {
      setMessage('Choose a chapter before generating the chapter-wise test.');
      return;
    }
    chapterTest.mutate();
  }

  const chartRows = trajectory.data ?? [];
  const chartPath = useMemo(() => {
    if (chartRows.length === 0) return { path: '', points: [] as Array<[number, number, string]> };

    const width = 540;
    const height = 180;
    const paddingX = 26;
    const paddingY = 24;
    const min = 0;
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
            <h1>Tests</h1>
            <p>Generate chapter tests, collect questions, then simulate.</p>
          </div>

          <div className="stitch-band-card stitch-mocks-header__stats">
            <div>
              <span>Latest score</span>
              <strong>{summary.data?.lastScore != null ? `${summary.data.lastScore}%` : '—'}</strong>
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
                {[0, 25, 50, 75, 100].map((value) => {
                  const y = 180 - 24 - (value / 100) * (180 - 48);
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
                    <text
                      textAnchor={index === 0 ? 'start' : index === chartPath.points.length - 1 ? 'end' : 'middle'}
                      x={x}
                      y="172"
                    >
                      {shortMockLabel(label)}
                    </text>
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
                  <div className="stitch-results-row__meta">
                    <strong>{presentMockName(result.name)}</strong>
                    <span>{result.date}</span>
                    <span>{result.time}</span>
                  </div>
                  <div className="stitch-results-row__score">
                    <strong>{`${result.score}%`}</strong>
                    <span>{formatPercentile(result.percentile)}</span>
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
                onClick={() => navigate('/app/mocks/custom-paper')}
                type="button"
              >
                <div className="stitch-launch-card__title">
                  <LibraryBig size={18} />
                  Custom Question Paper
                </div>
                <div className="stitch-launch-card__copy">
                  {`${customPaper.data?.questionCount ?? 0} saved questions from generated tests.`}
                </div>
                <div className="stitch-launch-card__cta">Open →</div>
              </button>

              <div className="stitch-launch-card stitch-test-config-card">
                <div className="stitch-launch-card__title">
                  <CalendarDays size={18} />
                  {weeklyTest.isPending ? 'Preparing...' : 'Weekly Test'}
                </div>
                <div className="stitch-launch-card__copy">Adaptive mixed practice from recent weak areas.</div>
                <div className="stitch-test-config-card__grid">
                  <ConfigSelect label="Class" value={weeklyClassLevel} onChange={(value) => setWeeklyClassLevel(Number(value))}>
                    {classLevels.map((value) => <option key={value} value={value}>{`Class ${value}`}</option>)}
                  </ConfigSelect>
                  <ConfigSelect label="Difficulty" value={weeklyDifficulty} onChange={(value) => setWeeklyDifficulty(value as AssessmentDifficulty)}>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="difficult">Hard</option>
                  </ConfigSelect>
                  <ConfigSelect label="Type" value={weeklyQuestionType} onChange={(value) => setWeeklyQuestionType(value as AssessmentQuestionType)}>
                    <option value="MCQ">MCQ</option>
                    <option value="FREE_RESPONSE">Descriptive</option>
                  </ConfigSelect>
                  <ConfigSelect label="Questions" value={weeklyQuestionCount} onChange={(value) => setWeeklyQuestionCount(Number(value))}>
                    {countOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                  </ConfigSelect>
                </div>
                <button
                  className="stitch-launch-card__cta stitch-test-config-card__button"
                  disabled={weeklyTest.isPending || chapterTest.isPending}
                  onClick={() => weeklyTest.mutate()}
                  type="button"
                >
                  Generate →
                </button>
              </div>

              <div className="stitch-launch-card stitch-test-config-card">
                <div className="stitch-launch-card__title">
                  <BookOpenCheck size={18} />
                  {chapterTest.isPending ? 'Preparing...' : 'Chapter-wise Test'}
                </div>
                <div className="stitch-launch-card__copy">Choose a DB chapter aligned to the selected class.</div>
                <div className="stitch-test-config-card__grid stitch-test-config-card__grid--chapter">
                  <ConfigSelect label="Class" value={chapterClassLevel} onChange={(value) => { setChapterClassLevel(Number(value)); setChapterCode(''); }}>
                    {classLevels.map((value) => <option key={value} value={value}>{`Class ${value}`}</option>)}
                  </ConfigSelect>
                  <ConfigSelect label="Chapter" value={chapterCode} onChange={setChapterCode} wide>
                    <option value="">{chapters.isLoading ? 'Loading chapters...' : 'Select chapter'}</option>
                    {chapterOptions.map((chapter) => (
                      <option key={chapter.chapterCode} value={chapter.chapterCode}>
                        {`${chapter.chapterNumber}. ${chapter.titleEn}`}
                      </option>
                    ))}
                  </ConfigSelect>
                  <ConfigSelect label="Difficulty" value={chapterDifficulty} onChange={(value) => setChapterDifficulty(value as AssessmentDifficulty)}>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="difficult">Hard</option>
                  </ConfigSelect>
                  <ConfigSelect label="Type" value={chapterQuestionType} onChange={(value) => setChapterQuestionType(value as AssessmentQuestionType)}>
                    <option value="MCQ">MCQ</option>
                    <option value="FREE_RESPONSE">Descriptive</option>
                  </ConfigSelect>
                  <ConfigSelect label="Questions" value={chapterQuestionCount} onChange={(value) => setChapterQuestionCount(Number(value))}>
                    {countOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                  </ConfigSelect>
                </div>
                <button
                  className="stitch-launch-card__cta stitch-test-config-card__button"
                  disabled={weeklyTest.isPending || chapterTest.isPending || !chapterCode}
                  onClick={startChapterTest}
                  type="button"
                >
                  Generate →
                </button>
              </div>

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
        </div>
      </div>
    </AppScaffold>
  );
}
