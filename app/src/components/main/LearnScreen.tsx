import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BarChart3, Sparkles, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  fetchConceptLessons,
  fetchMe,
  type ConceptLessonSummary,
  type NcertClass,
} from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  EmptyState,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

const classLabels: Record<NcertClass, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

const classOrder: NcertClass[] = ['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'];
const symbols = ['∫', '∑', '∆', 'π', 'ƒ', '√'];

type LessonFilter = 'all' | 'in-progress' | 'completed' | 'needs-review';

function lessonProgress(lesson: ConceptLessonSummary) {
  if (lesson.mastered) return 100;
  if (lesson.retrievalScore != null) return Math.max(18, Math.min(96, lesson.retrievalScore));
  if (lesson.currentStep != null) return Math.max(12, Math.min(88, (lesson.currentStep + 1) * 12));
  return 6;
}

function lessonState(lesson: ConceptLessonSummary): LessonFilter {
  if (lesson.mastered) return 'completed';
  if (lesson.retrievalScore != null && lesson.retrievalScore < 50) return 'needs-review';
  if (lesson.currentStep != null && lesson.currentStep > 0) return 'in-progress';
  return 'all';
}

function lessonGrade(score: number | null, mastered: boolean) {
  if (mastered) return 'A+';
  if (score == null) return '—';
  if (score >= 85) return 'A';
  if (score >= 70) return 'B+';
  if (score >= 55) return 'B';
  if (score >= 40) return 'C';
  return 'D';
}

function scoreTone(score: number | null, mastered: boolean) {
  if (mastered || (score ?? 0) >= 70) return 'app-score-badge--good';
  if ((score ?? 0) >= 45) return 'app-score-badge--warn';
  return 'app-score-badge--danger';
}

function lessonMeta(lesson: ConceptLessonSummary) {
  const state = lessonState(lesson);
  if (state === 'completed') return 'Complete';
  if (state === 'needs-review') return 'Needs review';
  if (state === 'in-progress') return `${Math.max(8, lesson.estimatedMin - (lesson.currentStep ?? 0) * 2)}m left`;
  return `~${lesson.estimatedMin}m`;
}

function compactText(text: string | null | undefined, max = 84) {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).replace(/[^\s]+$/, '').trim()}…`;
}

export function LearnScreen() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const [ncertClass, setNcertClass] = useState<NcertClass>('CLASS_11');
  const [filter, setFilter] = useState<LessonFilter>('all');

  useEffect(() => {
    if (me.data?.gradeLevel && classOrder.includes(me.data.gradeLevel)) {
      setNcertClass(me.data.gradeLevel);
    }
  }, [me.data?.gradeLevel]);

  const lessons = useQuery({
    queryKey: ['lessons', ncertClass],
    queryFn: () => fetchConceptLessons(ncertClass),
  });

  const filteredLessons = useMemo(() => {
    return (lessons.data ?? []).filter((lesson) => {
      if (filter === 'all') return true;
      return lessonState(lesson) === filter;
    });
  }, [filter, lessons.data]);

  const stats = useMemo(() => {
    const allLessons = lessons.data ?? [];
    const completed = allLessons.filter((lesson) => lesson.mastered).length;
    const inProgress = allLessons.filter((lesson) => lessonState(lesson) === 'in-progress').length;
    const review = allLessons.filter((lesson) => lessonState(lesson) === 'needs-review').length;
    const average = allLessons.length
      ? Math.round(allLessons.reduce((sum, lesson) => sum + lessonProgress(lesson), 0) / allLessons.length)
      : 0;

    return { completed, inProgress, review, average };
  }, [lessons.data]);

  const rescueQueue = useMemo(
    () => (lessons.data ?? []).filter((lesson) => lessonState(lesson) === 'needs-review').slice(0, 4),
    [lessons.data],
  );

  const momentumLessons = useMemo(
    () =>
      [...(lessons.data ?? [])]
        .sort((a, b) => lessonProgress(b) - lessonProgress(a))
        .slice(0, 4),
    [lessons.data],
  );

  const completionPct = lessons.data?.length ? Math.round((stats.completed / lessons.data.length) * 100) : 0;

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar
        contextIcon={<Sparkles size={12} />}
        contextLabel={`${classLabels[ncertClass]} mastery`}
        name={me.data?.name}
      />

      <div className="app-learn-shell">
        <div className="app-learn-main">
          <PageIntro title="Mastery" />

          <Card className="app-learn-hero">
            <CardContent className="app-panel-stack">
              <div className="app-learn-hero__row">
                <div className="app-learn-hero__copy">
                  <span className="app-inline-metric">Chapter map</span>
                  <h2 className="app-learn-hero__title">{classLabels[ncertClass]} recovery and momentum</h2>
                  <p className="app-learn-hero__description">
                    Recover weak chapters before they pile up.
                  </p>
                </div>
                <div className="app-learn-hero__stats">
                  <div className="app-learn-hero__stat">
                    <span className="app-inline-metric">Coverage</span>
                    <strong>{completionPct}%</strong>
                  </div>
                  <div className="app-learn-hero__stat">
                    <span className="app-inline-metric">Review queue</span>
                    <strong>{stats.review}</strong>
                  </div>
                </div>
              </div>

              <div className="app-chip-row">
                {classOrder.map((currentClass) => (
                  <Button
                    key={currentClass}
                    size="default"
                    variant={currentClass === ncertClass ? 'default' : 'secondary'}
                    onClick={() => setNcertClass(currentClass)}
                  >
                    {classLabels[currentClass]}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="app-grid-2">
            <MetricPanel label="Chapters" meta="seeded in this class" value={`${lessons.data?.length ?? 0}`} />
            <MetricPanel label="Average progress" meta="current completion" value={`${stats.average}%`} />
            <MetricPanel label="In progress" meta="active right now" value={`${stats.inProgress}`} />
            <MetricPanel label="Review queue" meta="needs another pass" value={`${stats.review}`} />
          </div>

          <Card className="app-learn-board">
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${filteredLessons.length} visible`} title="Chapters" />

              <div className="app-chip-row">
                {(['all', 'in-progress', 'completed', 'needs-review'] as LessonFilter[]).map((value) => (
                  <Button
                    key={value}
                    size="default"
                    variant={filter === value ? 'default' : 'secondary'}
                    onClick={() => setFilter(value)}
                  >
                    {value === 'all'
                      ? 'All'
                      : value === 'in-progress'
                        ? 'In progress'
                        : value === 'completed'
                          ? 'Completed'
                          : 'Needs review'}
                  </Button>
                ))}
              </div>

              {lessons.isLoading ? (
                <EmptyState description="Fetching your chapter map." title="Loading mastery" />
              ) : filteredLessons.length === 0 ? (
                <EmptyState
                  description="Switch filters or change class."
                  title="Nothing in this lane"
                />
              ) : (
                <div className="app-chapter-grid">
                  {filteredLessons.map((lesson, index) => {
                    const state = lessonState(lesson);
                    const progress = lessonProgress(lesson);
                    const tone = scoreTone(lesson.retrievalScore, lesson.mastered);

                    return (
                      <button
                        key={lesson.chapterCode}
                        className={`app-chapter-card${state === 'needs-review' ? ' app-chapter-card--alert' : ''}`}
                        onClick={() => navigate(`/app/learn/${lesson.chapterCode}`)}
                        type="button"
                      >
                        <div className="app-chapter-card__symbol">{symbols[index % symbols.length]}</div>
                        <div className="app-chapter-card__row">
                          <Badge variant={state === 'needs-review' ? 'warning' : 'secondary'}>
                            {`NCERT ${classLabels[lesson.ncertClass]} · ${lesson.chapterNumber}`}
                          </Badge>
                          <span className="app-inline-metric">{lessonMeta(lesson)}</span>
                        </div>
                        <div className="app-chapter-card__body">
                          <h3 className="app-chapter-card__title">{lesson.title}</h3>
                        </div>
                        <div className="app-chapter-card__progress">
                          <Progress value={progress} />
                          <div className={`app-score-badge ${tone}`}>{lessonGrade(lesson.retrievalScore, lesson.mastered)}</div>
                        </div>
                        <div className="app-chapter-card__footer">
                          <span className="app-inline-metric">{`~${lesson.estimatedMin} min`}</span>
                          <span className="app-inline-metric">{`load ${lesson.cognitiveLoad}`}</span>
                          <span className="app-chapter-card__cta">
                            Open
                            <ArrowRight size={14} />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="app-learn-side">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">Chapter brief</div>
            <div className="app-mentor-card__quote">
              {rescueQueue.length > 0
                ? `“${rescueQueue[0].title} should be recovered before you keep pushing fresh chapters.”`
                : '“Weak chapters surface here first.”'}
            </div>
            <div className="app-mentor-card__meta">
              {rescueQueue.length > 0
                ? `${rescueQueue.length} chapter${rescueQueue.length === 1 ? '' : 's'} need another pass.`
                : 'No urgent queue right now.'}
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${rescueQueue.length} urgent`} title="Recover first" />
              {rescueQueue.length > 0 ? (
                <div className="app-focus-list">
                  {rescueQueue.map((lesson) => (
                    <button
                      key={lesson.chapterCode}
                      className="app-focus-button"
                      onClick={() => navigate(`/app/learn/${lesson.chapterCode}`)}
                      type="button"
                    >
                      <div className="app-focus-button__icon">
                        <Target size={15} />
                      </div>
                      <div className="app-focus-button__body">
                        <div className="app-focus-button__title">{lesson.title}</div>
                        <div className="app-focus-button__meta">{`${lessonProgress(lesson)}% ready · ~${lesson.estimatedMin} min · load ${lesson.cognitiveLoad}`}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  description="Finish another lesson or mock to refresh it."
                  title="No urgent recoveries"
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="best moving" title="Momentum chapters" />
              {momentumLessons.length > 0 ? (
                <div className="app-compact-list">
                  {momentumLessons.map((lesson) => (
                    <div key={lesson.chapterCode} className="app-momentum-row">
                      <div className="app-momentum-row__top">
                        <span>{lesson.title}</span>
                        <span>{lessonProgress(lesson)}%</span>
                      </div>
                      <Progress value={lessonProgress(lesson)} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  description="Progress leaders show up here once chapters move."
                  title="No movement yet"
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="signals" title="Pulse" />
              <div className="app-focus-list">
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-primary)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Average completion</div>
                    <div className="app-focus-item__meta">{`${stats.average}% across ${lessons.data?.length ?? 0} chapters.`}</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-accent)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Review pressure</div>
                    <div className="app-focus-item__meta">{`${stats.review} chapters need another pass.`}</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-success)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Next move</div>
                    <div className="app-focus-item__meta">
                      {rescueQueue[0]
                        ? `Open ${compactText(rescueQueue[0].title, 38)} next.`
                        : 'Keep the active chapters moving.'}
                    </div>
                  </div>
                </div>
              </div>
              <Button onClick={() => navigate('/app/report')} variant="subtle">
                <BarChart3 size={16} />
                Weekly report
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
