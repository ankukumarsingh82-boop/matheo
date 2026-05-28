import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar
        contextIcon={<Sparkles size={12} />}
        contextLabel={`${classLabels[ncertClass]} mastery`}
        name={me.data?.name}
      />

      <PageIntro
        title="Mastery"
        description="Track which chapters are moving, which ones are settled, and where your next review session should land."
      />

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

      <div className="app-grid-2">
        <MetricPanel label="Chapters" meta="seeded in this class" value={`${lessons.data?.length ?? 0}`} />
        <MetricPanel label="Average progress" meta="current completion" value={`${stats.average}%`} />
        <MetricPanel label="In progress" meta="active right now" value={`${stats.inProgress}`} />
        <MetricPanel label="Review queue" meta="needs another pass" value={`${stats.review}`} />
      </div>

      <Card className="app-subject-card">
        <CardContent className="app-stack">
          <div className="app-subject-card__stat-row">
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">Completed</span>
              <span className="app-subject-card__stat-value">{stats.completed}</span>
            </div>
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">In progress</span>
              <span className="app-subject-card__stat-value">{stats.inProgress}</span>
            </div>
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">Needs review</span>
              <span className="app-subject-card__stat-value">{stats.review}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <SectionHeading meta={`${filteredLessons.length} visible`} title="Progress check" />
      <Tabs value={filter} onValueChange={(value) => setFilter(value as LessonFilter)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="in-progress">In progress</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
          <TabsTrigger value="needs-review">Needs review</TabsTrigger>
        </TabsList>
        <TabsContent value={filter}>
          {lessons.isLoading ? (
            <EmptyState description="Fetching your chapter map for this class." title="Loading mastery" />
          ) : filteredLessons.length === 0 ? (
            <EmptyState
              description="Try switching the filter or choose another class to browse chapters."
              title="Nothing in this lane"
            />
          ) : (
            <div className="app-list">
              {filteredLessons.map((lesson, index) => {
                const state = lessonState(lesson);
                const progress = lessonProgress(lesson);
                const tone = scoreTone(lesson.retrievalScore, lesson.mastered);

                return (
                  <Card
                    key={lesson.chapterCode}
                    className={`app-plan-card${state === 'needs-review' ? ' app-plan-card--alert' : ''}`}
                    onClick={() => navigate(`/app/learn/${lesson.chapterCode}`)}
                  >
                    <CardContent className="app-plan-card__content">
                      <div className="app-plan-card__symbol">{symbols[index % symbols.length]}</div>
                      <div className="app-plan-card__body">
                        <div className="app-plan-card__row">
                          <Badge variant={state === 'needs-review' ? 'warning' : 'secondary'}>
                            {`NCERT ${classLabels[lesson.ncertClass]} · ${lesson.chapterNumber}`}
                          </Badge>
                          <span className="app-plan-card__meta">{lessonMeta(lesson)}</span>
                        </div>
                        <div>
                          <h3 className="app-plan-card__title">{lesson.title}</h3>
                          <p className="app-plan-card__description">{lesson.bigIdea}</p>
                        </div>
                        <div className="app-plan-card__footer">
                          <div style={{ flex: 1 }}>
                            <Progress value={progress} />
                          </div>
                          <div className={`app-score-badge ${tone}`}>{lessonGrade(lesson.retrievalScore, lesson.mastered)}</div>
                        </div>
                        <div className="app-inline-meta">
                          <span className="app-inline-metric">{`~${lesson.estimatedMin} min`}</span>
                          <span className="app-inline-metric">{`load ${lesson.cognitiveLoad}`}</span>
                          <Button size="sm" variant="link">
                            Open
                            <ArrowRight size={14} />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </AppScaffold>
  );
}
