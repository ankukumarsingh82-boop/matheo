import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookCheck, Clock3, ListChecks, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { clearCustomQuestionPaper, fetchCustomQuestionPaper } from '../../lib/mathHelper';
import type { MathHelperAssessmentQuestion } from '../../lib/mathHelper';
import MathText from '../MathText';
import { AppScaffold, EmptyState } from './AppScaffold';
import { TabBar } from './TabBar';

function formatQuestionType(value?: string | null) {
  if (!value) return 'Question';
  return value
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatDifficulty(question: MathHelperAssessmentQuestion) {
  if (question.difficultyTag?.trim()) {
    return question.difficultyTag.charAt(0).toUpperCase() + question.difficultyTag.slice(1);
  }
  return question.difficultyLevel ? `Level ${question.difficultyLevel}` : 'Mixed';
}

export function CustomQuestionPaperScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const paper = useQuery({ queryKey: ['custom-question-paper'], queryFn: fetchCustomQuestionPaper });
  const clearPaper = useMutation({
    mutationFn: clearCustomQuestionPaper,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['custom-question-paper'] });
    },
  });
  const questions = paper.data?.questions ?? [];

  function deletePaper() {
    if (!questions.length || clearPaper.isPending) return;
    const confirmed = window.confirm('Delete this custom question paper and start fresh? This removes all saved questions from it.');
    if (confirmed) clearPaper.mutate();
  }

  return (
    <AppScaffold footer={<TabBar />}>
      <div className="stitch-page stitch-generated-page">
        <header className="stitch-page-header">
          <div className="stitch-generated-page__back">
            <Button onClick={() => navigate('/app/mocks')} size="sm" type="button" variant="ghost">
              <ArrowLeft size={16} />
              Back to tests
            </Button>
            <Badge variant="accent">Custom paper</Badge>
          </div>
          <h1>{paper.data?.title ?? 'Custom Question Paper'}</h1>
          <p>Your miscellaneous collection of questions saved from generated tests.</p>
        </header>

        {!paper.isLoading && questions.length === 0 ? (
          <EmptyState
            action={(
              <Button onClick={() => navigate('/app/mocks')} type="button" variant="outline">
                Generate chapter test
              </Button>
            )}
            description="Open a generated chapter-wise test and use Add on questions you want to keep."
            title="No saved questions yet"
          />
        ) : (
          <div className="stitch-generated-layout">
            <div className="stitch-generated-rail">
              <Card className="stitch-generated-summary">
                <CardHeader className="stitch-generated-summary__header">
                  <div className="stitch-generated-summary__eyebrow">
                    <BookCheck size={14} />
                    <span>Saved paper</span>
                  </div>
                  <CardTitle>{paper.data?.title ?? 'Custom Question Paper'}</CardTitle>
                  <CardDescription>Build this paper question-by-question from generated tests.</CardDescription>
                </CardHeader>
                <CardContent className="stitch-generated-summary__content">
                  <div className="stitch-generated-summary__stats">
                    <div className="stitch-generated-summary__stat">
                      <ListChecks size={16} />
                      <div>
                        <span>Questions</span>
                        <strong>{paper.data?.questionCount ?? 0}</strong>
                      </div>
                    </div>
                    <div className="stitch-generated-summary__stat">
                      <Clock3 size={16} />
                      <div>
                        <span>Practice time</span>
                        <strong>{`${paper.data?.durationMinutes ?? 0} min`}</strong>
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className="stitch-generated-summary__actions">
                    <Button onClick={() => navigate('/app/mocks')} type="button">
                      Add more questions
                    </Button>
                    <Button disabled={clearPaper.isPending} onClick={deletePaper} type="button" variant="destructive">
                      <Trash2 size={16} />
                      {clearPaper.isPending ? 'Deleting...' : 'Delete paper'}
                    </Button>
                  </div>
                  {clearPaper.isError ? <div className="stitch-inline-note stitch-inline-note--warning">Could not delete the paper. Try again.</div> : null}
                </CardContent>
              </Card>
            </div>

            <Card className="stitch-generated-paper">
              <CardHeader className="stitch-generated-paper__header">
                <div>
                  <div className="stitch-generated-paper__eyebrow">Question set</div>
                  <CardTitle>{paper.isLoading ? 'Loading...' : `${questions.length} questions`}</CardTitle>
                  <CardDescription>Rendered like generated tests, but saved permanently to your account.</CardDescription>
                </div>
                <Badge variant="secondary">Custom</Badge>
              </CardHeader>
              <Separator />
              <div className="stitch-generated-paper__scroll">
                <div className="stitch-generated-paper__list">
                  {questions.map((item, index) => {
                    const question = item.question;
                    return (
                      <Card className="stitch-generated-question" key={item.id}>
                        <CardContent className="stitch-generated-question__content">
                          <div className="stitch-generated-question__meta">
                            <Badge variant="accent">{`Q${index + 1}`}</Badge>
                            <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                            <Badge variant="outline">{formatDifficulty(question)}</Badge>
                            {item.sourceAssessment ? <Badge variant="secondary">{item.sourceAssessment}</Badge> : null}
                            <span>{`~${Math.max(1, Math.ceil((question.estimatedTimeSec ?? 120) / 60))} min`}</span>
                          </div>

                          <div className="stitch-generated-question__body">
                            <MathText text={question.body} />
                          </div>

                          {question.options?.length ? (
                            <div className="stitch-generated-question__options">
                              {question.options.map((option, optionIndex) => (
                                <div className="stitch-generated-question__option" key={`${item.id}-${optionIndex}`}>
                                  <span className="stitch-generated-question__option-label">
                                    {String.fromCharCode(65 + optionIndex)}
                                  </span>
                                  <MathText text={option} />
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>
    </AppScaffold>
  );
}
