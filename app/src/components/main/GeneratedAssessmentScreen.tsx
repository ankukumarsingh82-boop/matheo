import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookCheck, Check, Clock3, ListChecks, Plus, Sparkles, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type { MathHelperAssessmentQuestion, MathHelperAssessmentResponse } from '../../lib/mathHelper';
import { addQuestionToCustomPaper } from '../../lib/mathHelper';
import MathText from '../MathText';
import { AppScaffold, EmptyState } from './AppScaffold';
import { TabBar } from './TabBar';

const STORAGE_KEY = 'mathema.generated-assessment';

type GeneratedAssessmentState = {
  assessment: MathHelperAssessmentResponse;
  source: 'weekly' | 'chapter';
};

type McqAnswerState = {
  selectedIndex: number;
  isCorrect: boolean;
  wrongAttempts: number;
};

function isGeneratedAssessmentState(value: unknown): value is GeneratedAssessmentState {
  const candidate = value as GeneratedAssessmentState | null;
  return !!candidate?.assessment && Array.isArray(candidate.assessment.questions) && typeof candidate.source === 'string';
}

function loadStoredAssessment(): GeneratedAssessmentState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isGeneratedAssessmentState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function formatQuestionType(value: string) {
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
  return `Level ${question.difficultyLevel}`;
}

function formatSourceLabel(source: GeneratedAssessmentState['source']) {
  return source === 'chapter' ? 'Chapter test' : 'Weekly test';
}

function formatFocusLabel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return value;

  return trimmed
    .replace(/^C(\d+)_/i, 'Class $1 ')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function normalizeAnswerText(value: string) {
  return value
    .trim()
    .replace(/^[([{]?\s*[A-Da-d1-4]\s*[\]).:-]\s*/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function correctOptionIndex(question: MathHelperAssessmentQuestion) {
  const answer = question.answer?.trim();
  const options = question.options ?? [];
  if (!answer || !options.length) return -1;

  const letterMatch = answer.match(/^(?:option\s*)?([A-Da-d])(?:\b|[).:-])/);
  if (letterMatch) return letterMatch[1].toUpperCase().charCodeAt(0) - 65;

  const numberMatch = answer.match(/^([1-4])(?:\b|[).:-])/);
  if (numberMatch) return Number(numberMatch[1]) - 1;

  const normalizedAnswer = normalizeAnswerText(answer);
  return options.findIndex((option) => normalizeAnswerText(option) === normalizedAnswer);
}

export function GeneratedAssessmentScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [addedQuestionIds, setAddedQuestionIds] = useState<Set<string>>(() => new Set());
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, McqAnswerState>>({});
  const [addMessage, setAddMessage] = useState<string | null>(null);
  const state = useMemo<GeneratedAssessmentState | null>(() => {
    if (isGeneratedAssessmentState(location.state)) return location.state;
    return loadStoredAssessment();
  }, [location.state]);

  useEffect(() => {
    if (!state) return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const addQuestion = useMutation({
    mutationFn: (question: MathHelperAssessmentQuestion) => addQuestionToCustomPaper({
      question,
      assessmentTitle: state?.assessment.title,
      sourceType: state?.source,
    }),
    onSuccess: (result, question) => {
      setAddedQuestionIds((current) => new Set(current).add(question.questionId));
      setAddMessage(result.added ? 'Added to your custom question paper.' : 'That question is already in your custom paper.');
      queryClient.invalidateQueries({ queryKey: ['custom-question-paper'] });
    },
    onError: (error: any) => {
      const message = error?.response?.data?.error?.message ?? error?.response?.data?.message ?? error?.message ?? 'Could not add question.';
      setAddMessage(typeof message === 'string' ? message : 'Could not add question.');
    },
  });

  if (!state) {
    return (
      <AppScaffold footer={<TabBar />}>
        <div className="stitch-page">
          <header className="stitch-page-header">
            <div className="stitch-generated-page__back">
              <Button onClick={() => navigate('/app/mocks')} size="sm" type="button" variant="ghost">
                <ArrowLeft size={16} />
                Back to mocks
              </Button>
            </div>
            <h1>Generated paper</h1>
            <p>There is no active generated paper to review right now.</p>
          </header>
          <EmptyState
            action={(
              <Button onClick={() => navigate('/app/mocks')} type="button" variant="outline">
                Open mocks
              </Button>
            )}
            description="Generate a weekly or chapter test from the mocks launchpad and it will open here."
            title="Nothing queued"
          />
        </div>
      </AppScaffold>
    );
  }

  const { assessment, source } = state;
  const focus = assessment.revisionFocus.filter(Boolean);

  const selectMcqOption = (question: MathHelperAssessmentQuestion, questionKey: string, optionIndex: number) => {
    const answerIndex = correctOptionIndex(question);
    if (answerIndex < 0) return;

    setMcqAnswers((current) => {
      const previous = current[questionKey];
      if (previous?.isCorrect) return current;

      const isCorrect = optionIndex === answerIndex;
      return {
        ...current,
        [questionKey]: {
          selectedIndex: optionIndex,
          isCorrect,
          wrongAttempts: (previous?.wrongAttempts ?? 0) + (isCorrect ? 0 : 1),
        },
      };
    });
  };

  return (
    <AppScaffold footer={<TabBar />}>
      <div className="stitch-page stitch-generated-page">
        <header className="stitch-page-header">
          <div className="stitch-generated-page__back">
            <Button onClick={() => navigate('/app/mocks')} size="sm" type="button" variant="ghost">
              <ArrowLeft size={16} />
              Back to mocks
            </Button>
            <Badge variant="accent">{formatSourceLabel(source)}</Badge>
          </div>
          <h1>{assessment.title}</h1>
          <p>Generated papers now open in their own review workspace so the mocks dashboard stays clean.</p>
        </header>

        <div className="stitch-generated-layout">
          <div className="stitch-generated-rail">
            <Card className="stitch-generated-summary">
              <CardHeader className="stitch-generated-summary__header">
                <div className="stitch-generated-summary__eyebrow">
                  <Sparkles size={14} />
                  <span>Assessment overview</span>
                </div>
                <CardTitle>{assessment.title}</CardTitle>
                <CardDescription>Review the generated set, then work through it without the mocks page stretching underneath.</CardDescription>
              </CardHeader>
              <CardContent className="stitch-generated-summary__content">
                <div className="stitch-generated-summary__stats">
                  <div className="stitch-generated-summary__stat">
                    <ListChecks size={16} />
                    <div>
                      <span>Questions</span>
                      <strong>{assessment.questionCount}</strong>
                    </div>
                  </div>
                  <div className="stitch-generated-summary__stat">
                    <Clock3 size={16} />
                    <div>
                      <span>Duration</span>
                      <strong>{`${assessment.durationMinutes} min`}</strong>
                    </div>
                  </div>
                  <div className="stitch-generated-summary__stat">
                    <BookCheck size={16} />
                    <div>
                      <span>Class</span>
                      <strong>{assessment.classLevel ? `Class ${assessment.classLevel}` : 'Adaptive mix'}</strong>
                    </div>
                  </div>
                </div>

                <Separator />

                <div className="stitch-generated-summary__focus">
                  <div className="stitch-generated-summary__label">Revision focus</div>
                  {focus.length ? (
                    <div className="stitch-generated-summary__chips">
                      {focus.map((item) => (
                        <Badge key={item} variant="outline">{formatFocusLabel(item)}</Badge>
                      ))}
                    </div>
                  ) : (
                    <div className="stitch-empty-inline">No focus tags were returned for this paper.</div>
                  )}
                </div>

                <Separator />

                <div className="stitch-generated-summary__actions">
                  <Button onClick={() => navigate('/app/mocks')} type="button">
                    Generate another
                  </Button>
                  <Button onClick={() => navigate('/app/mocks/custom-paper')} type="button" variant="outline">
                    Open custom paper
                  </Button>
                  <Button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} type="button" variant="outline">
                    Back to top
                  </Button>
                </div>
                {addMessage ? <div className="stitch-empty-inline">{addMessage}</div> : null}
              </CardContent>
            </Card>
          </div>

          <Card className="stitch-generated-paper">
            <CardHeader className="stitch-generated-paper__header">
              <div>
                <div className="stitch-generated-paper__eyebrow">Question set</div>
                <CardTitle>{`${assessment.questionCount} questions`}</CardTitle>
                <CardDescription>Contained in a dedicated panel instead of the mocks homepage.</CardDescription>
              </div>
              <Badge variant="secondary">{`${assessment.durationMinutes} min`}</Badge>
            </CardHeader>
            <Separator />
            <div className="stitch-generated-paper__scroll">
              <div className="stitch-generated-paper__list">
                {assessment.questions.map((question, index) => {
                  const questionKey = question.questionId || `${question.body}-${index}`;
                  const answerState = mcqAnswers[questionKey];
                  const answerIndex = correctOptionIndex(question);
                  const canSolveMcq = answerIndex >= 0;
                  const showHint = !!answerState && !answerState.isCorrect && answerState.wrongAttempts > 0;

                  return (
                    <Card className="stitch-generated-question" key={questionKey}>
                      <CardContent className="stitch-generated-question__content">
                        <div className="stitch-generated-question__meta">
                          <Badge variant="accent">{`Q${index + 1}`}</Badge>
                          <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                          <Badge variant="outline">{formatDifficulty(question)}</Badge>
                          <span>{`~${Math.max(1, Math.ceil(question.estimatedTimeSec / 60))} min`}</span>
                          <Button
                            disabled={addQuestion.isPending || addedQuestionIds.has(question.questionId)}
                            onClick={() => addQuestion.mutate(question)}
                            size="sm"
                            type="button"
                            variant={addedQuestionIds.has(question.questionId) ? 'secondary' : 'outline'}
                          >
                            {addedQuestionIds.has(question.questionId) ? <Check size={14} /> : <Plus size={14} />}
                            {addedQuestionIds.has(question.questionId) ? 'Added' : 'Add to custom paper'}
                          </Button>
                        </div>

                        <div className="stitch-generated-question__body">
                          <MathText text={question.body} />
                        </div>

                        {question.options?.length ? (
                          <div className="stitch-generated-question__options">
                            {question.options.map((option, optionIndex) => {
                              const isSelected = answerState?.selectedIndex === optionIndex;
                              const optionClassName = [
                                'stitch-generated-question__option',
                                canSolveMcq ? 'stitch-generated-question__option--interactive' : '',
                                isSelected && answerState?.isCorrect ? 'stitch-generated-question__option--correct' : '',
                                isSelected && answerState && !answerState.isCorrect ? 'stitch-generated-question__option--wrong' : '',
                              ].filter(Boolean).join(' ');

                              return (
                                <button
                                  aria-pressed={isSelected}
                                  className={optionClassName}
                                  disabled={!canSolveMcq || answerState?.isCorrect}
                                  key={`${questionKey}-${optionIndex}`}
                                  onClick={() => selectMcqOption(question, questionKey, optionIndex)}
                                  type="button"
                                >
                                  <span className="stitch-generated-question__option-label">
                                    {String.fromCharCode(65 + optionIndex)}
                                  </span>
                                  <MathText text={option} />
                                  {isSelected ? (
                                    <span className="stitch-generated-question__option-result">
                                      {answerState?.isCorrect ? <Check size={16} /> : <X size={16} />}
                                      {answerState?.isCorrect ? 'Correct' : 'Try again'}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                        {answerState?.isCorrect ? (
                          <div className="stitch-generated-question__feedback stitch-generated-question__feedback--correct">
                            Correct. Nice work.
                          </div>
                        ) : null}
                        {showHint ? (
                          <div className="stitch-generated-question__feedback stitch-generated-question__feedback--hint">
                            <strong>Hint:</strong>{' '}
                            <MathText text={question.hints?.[0] || 'No hint was generated for this question.'} />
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
      </div>
    </AppScaffold>
  );
}
