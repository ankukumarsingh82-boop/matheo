import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fetchConceptLessons, fetchMe, type ConceptLessonSummary, type CurriculumSubject, type NcertClass } from '../../lib/queries';
import { AppScaffold } from './AppScaffold';
import { CurriculumModuleCard } from './curriculum/CurriculumModuleCard';
import { SubjectSwitcher } from './SubjectSwitcher';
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

type LessonFilter = 'all' | 'in-progress' | 'completed' | 'needs-review';

function lessonProgress(lesson: ConceptLessonSummary) {
  if (lesson.mastered) return 100;
  if (lesson.retrievalScore != null) return Math.max(18, Math.min(96, lesson.retrievalScore));
  if (lesson.currentStep != null) return Math.max(12, Math.min(88, (lesson.currentStep + 1) * 12));
  return 0;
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

const filters: Array<{ value: LessonFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'in-progress', label: 'Progress' },
  { value: 'completed', label: 'Done' },
  { value: 'needs-review', label: 'Review' },
];

function lessonSlotKey(lesson: ConceptLessonSummary) {
  return `${lesson.ncertClass}::${lesson.chapterNumber}`;
}

function pickPreferredLesson(a: ConceptLessonSummary, b: ConceptLessonSummary) {
  const progressDelta = lessonProgress(b) - lessonProgress(a);
  if (progressDelta !== 0) return progressDelta;

  const masteredDelta = Number(b.mastered) - Number(a.mastered);
  if (masteredDelta !== 0) return masteredDelta;

  const scoreDelta = (b.retrievalScore ?? -1) - (a.retrievalScore ?? -1);
  if (scoreDelta !== 0) return scoreDelta;

  const stepDelta = (b.currentStep ?? 0) - (a.currentStep ?? 0);
  if (stepDelta !== 0) return stepDelta;

  const loadDelta = b.cognitiveLoad - a.cognitiveLoad;
  if (loadDelta !== 0) return loadDelta;

  const timeDelta = b.estimatedMin - a.estimatedMin;
  if (timeDelta !== 0) return timeDelta;

  return a.chapterCode.localeCompare(b.chapterCode);
}

function dedupeLessons(lessons: ConceptLessonSummary[]) {
  const bySlot = new Map<string, ConceptLessonSummary>();
  for (const lesson of lessons) {
    const key = lessonSlotKey(lesson);
    const existing = bySlot.get(key);
    if (!existing || pickPreferredLesson(existing, lesson) > 0) {
      bySlot.set(key, lesson);
    }
  }
  return Array.from(bySlot.values()).sort((a, b) => a.chapterNumber - b.chapterNumber);
}

export function LearnScreen({ subject }: { subject?: CurriculumSubject }) {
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
    queryKey: ['lessons', subject?.slug ?? 'mathematics', ncertClass],
    queryFn: () => fetchConceptLessons(ncertClass, subject?.slug ?? 'mathematics'),
  });

  const dedupedLessons = useMemo(() => dedupeLessons(lessons.data ?? []), [lessons.data]);

  const filteredLessons = useMemo(
    () => dedupedLessons.filter((lesson) => (filter === 'all' ? true : lessonState(lesson) === filter)),
    [dedupedLessons, filter],
  );

  const stats = useMemo(() => {
    const allLessons = dedupedLessons;
    const completed = allLessons.filter((lesson) => lesson.mastered).length;
    const review = allLessons.filter((lesson) => lessonState(lesson) === 'needs-review').length;
    const totalMinutes = allLessons.reduce((sum, lesson) => sum + lesson.estimatedMin, 0);
    const coverage = allLessons.length ? Math.round((completed / allLessons.length) * 100) : 0;

    return {
      completed,
      coverage,
      review,
      totalHours: Math.max(0, Math.round(totalMinutes / 60)),
    };
  }, [dedupedLessons]);

  const rescueQueue = useMemo(
    () => dedupedLessons.filter((lesson) => lessonState(lesson) === 'needs-review').slice(0, 2),
    [dedupedLessons],
  );

  const momentumLessons = useMemo(
    () =>
      [...dedupedLessons]
        .sort((a, b) => lessonProgress(b) - lessonProgress(a))
        .slice(0, 2),
    [dedupedLessons],
  );

  return (
    <AppScaffold className="stitch-shell--curriculum" footer={<TabBar />}>
      <div className="stitch-page stitch-curriculum-page">
        {subject ? (
          <div className="subject-mobile-switcher">
            <SubjectSwitcher />
          </div>
        ) : null}
        <header className="stitch-page-header stitch-curriculum-header">
          <div className="stitch-curriculum-header__copy">
            <h1>
              {classLabels[ncertClass]} <span className="stitch-italic">{subject?.name ?? 'Mathematics'}</span>
            </h1>
            <p>Track recovery, review, and pace.</p>
          </div>

          <div className="stitch-band-card stitch-curriculum-header__stats">
            <div>
              <span>Coverage</span>
              <strong>{`${stats.coverage}%`}</strong>
            </div>
            <div>
              <span>Review Queue</span>
              <strong>{stats.review}</strong>
            </div>
            <div>
              <span>Est. Time</span>
              <strong>{`${stats.totalHours}h`}</strong>
            </div>
          </div>
        </header>

        <Tabs onValueChange={(value) => setFilter(value as LessonFilter)} value={filter}>
          <div className="stitch-filter-tabs">
            <TabsList className="stitch-filter-tabs__list">
              {filters.map((item) => (
                <TabsTrigger key={item.value} className="stitch-filter-tabs__trigger" value={item.value}>
                  {item.label}
                  {item.value === 'needs-review' && stats.review > 0 ? (
                    <Badge className="stitch-filter-tabs__count" variant="secondary">
                      {stats.review}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>

        <div className="stitch-curriculum-layout">
          <div className="stitch-curriculum-layout__aside">
            <CardBlock
              className="stitch-recovery-card"
              icon={<AlertTriangle size={18} />}
              title="Recover First"
            >
              <p>Clear the blockers first.</p>
              <div className="stitch-recovery-list">
                {rescueQueue.length > 0 ? rescueQueue.map((lesson) => (
                  <button
                    key={lesson.chapterCode}
                    className="stitch-recovery-item"
                    onClick={() => navigate(`/app/learn/${lesson.chapterCode}`)}
                    type="button"
                  >
                    <div>
                      <strong>{lesson.title}</strong>
                      <span>{`${lessonProgress(lesson)}% · Ch ${lesson.chapterNumber}`}</span>
                    </div>
                    <ArrowRight size={16} />
                  </button>
                )) : (
                  <div className="stitch-empty-inline">No urgent recoveries.</div>
                )}
              </div>
            </CardBlock>

            <CardBlock
              className="stitch-momentum-card"
              icon={<TrendingUp size={18} />}
              title="Momentum"
            >
              <div className="stitch-momentum-list">
                {momentumLessons.length > 0 ? momentumLessons.map((lesson) => (
                  <div key={lesson.chapterCode} className="stitch-momentum-item">
                    <div className="stitch-momentum-item__row">
                      <span>{lesson.title}</span>
                      <strong>{`${lessonProgress(lesson)}%`}</strong>
                    </div>
                    <div className="stitch-progress-bar">
                      <span style={{ width: `${lessonProgress(lesson)}%` }} />
                    </div>
                  </div>
                )) : (
                  <div className="stitch-empty-inline">Progress shows up here.</div>
                )}
              </div>
            </CardBlock>
          </div>

          <div className="stitch-curriculum-layout__modules">
            {filteredLessons.map((lesson) => (
              <CurriculumModuleCard
                badge={`Mod ${String(lesson.chapterNumber).padStart(2, '0')}`}
                cta={lesson.mastered ? 'Review' : lesson.currentStep ? 'Continue' : 'Start'}
                estimatedMin={lesson.estimatedMin}
                key={lesson.chapterCode}
                load={lesson.cognitiveLoad}
                onOpen={() => navigate(`/app/learn/${lesson.chapterCode}`)}
                progress={lessonProgress(lesson)}
                score={lessonGrade(lesson.retrievalScore, lesson.mastered)}
                state={lessonState(lesson)}
                title={lesson.title}
              />
            ))}
            {lessons.isLoading ? (
              <div className="stitch-empty-inline stitch-empty-inline--card">Loading modules...</div>
            ) : null}
            {!lessons.isLoading && filteredLessons.length === 0 ? (
              <div className="stitch-empty-inline stitch-empty-inline--card">No modules in this lane.</div>
            ) : null}
          </div>
        </div>
      </div>
    </AppScaffold>
  );
}

function CardBlock({
  children,
  className,
  icon,
  title,
}: {
  children: ReactNode;
  className?: string;
  icon: ReactNode;
  title: string;
}) {
  return (
    <CardContentBlock className={className}>
      <div className="stitch-card-title">
        {icon}
        <h2>{title}</h2>
      </div>
      {children}
    </CardContentBlock>
  );
}

function CardContentBlock({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`stitch-surface-card stitch-card-shell ${className ?? ''}`.trim()}>
      <CardContent className="stitch-card-shell__content">{children}</CardContent>
    </Card>
  );
}
