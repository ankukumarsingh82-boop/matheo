import { ChevronDown, ListChecks } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import {
  customSelectWorksheet,
  fetchKbChapters,
  fetchKbConcepts,
  fetchKbQuestions,
  type CustomSelectQuestionType,
  type WorksheetDraft,
} from '../../../lib/queries';
import {
  SECTION_TYPE_OPTIONS,
  nextSectionLabel,
  type QuickSectionQuestionType,
  type QuickWorksheetSection,
} from '../../../lib/worksheet/section-presets';
import { buildQuickWorksheetTitle } from '../../../lib/worksheet/worksheet-title';
import type { QuickChapterSelection } from './TopicsStep';
import CustomSelectMarksStep from './CustomSelectMarksStep';
import CustomSelectQuestionCard from './CustomSelectQuestionCard';
import {
  ALL_CONCEPTS_VALUE,
  CUSTOM_SELECT_CONCEPT_FILTER_ENABLED,
  chapterSelectLabel,
  customSelectConceptDisabled,
  customSelectTypeTabsEnabled,
  nextCustomSelectOnChapterChange,
  nextCustomSelectOnClassChange,
  nextStoredConceptCode,
} from './custom-select-filters';

const STORAGE_PREFIX = 'vedora.teacher.custom-select.';
const PAGE_SIZE = 20;
const CLASS_OPTIONS = [7, 8, 9, 10, 11, 12] as const;
const SECTION_ORDER: QuickSectionQuestionType[] = ['mcq', 'very_short', 'short', 'long', 'case_study'];
const CATALOG_SECTION_LABELS: Record<QuickSectionQuestionType, string> = {
  mcq: 'MCQ',
  very_short: 'Very Short',
  short: 'Short',
  long: 'Long',
  case_study: 'Case Study',
};
const MARKS_DEFAULTS: Record<QuickSectionQuestionType, number> = {
  mcq: 1,
  very_short: 2,
  short: 3,
  long: 5,
  case_study: 5,
};

type BasketItem = {
  id: string;
  questionType: QuickSectionQuestionType;
  chapterId: string;
  chapterTitle: string;
  chapterNumber: number;
  canonicalChapterId?: string;
  documentId?: string;
};

type StoredCustomSelect = {
  classLevel: string;
  chapter: QuickChapterSelection | null;
  conceptCode: string;
  sectionType: QuickSectionQuestionType;
  basket: BasketItem[];
  step: 'browse' | 'marks';
};

function storageKey(classId: string) {
  return `${STORAGE_PREFIX}${classId}`;
}

function loadStored(classId: string): StoredCustomSelect | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(storageKey(classId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCustomSelect;
    return {
      ...parsed,
      conceptCode:
        CUSTOM_SELECT_CONCEPT_FILTER_ENABLED && typeof parsed.conceptCode === 'string'
          ? parsed.conceptCode
          : ALL_CONCEPTS_VALUE,
    };
  } catch {
    return null;
  }
}

function kbChaptersErrorMessage(error: unknown) {
  const response = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })?.response?.data;
  const message = response?.error?.message ?? response?.message ?? (error as Error)?.message;
  return typeof message === 'string' && message.trim()
    ? message.trim()
    : 'Could not load chapters from your question bank. Please try again.';
}

function queryErrorMessage(error: unknown, fallback: string) {
  const response = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })?.response?.data;
  const message = response?.error?.message ?? response?.message ?? (error as Error)?.message;
  return typeof message === 'string' && message.trim() ? message.trim() : fallback;
}

function firstSectionWithQuestions(
  counts?: Partial<Record<QuickSectionQuestionType, number>> | null,
): QuickSectionQuestionType | null {
  return SECTION_ORDER.find((type) => (counts?.[type] ?? 0) > 0) ?? null;
}

function sectionsFromBasket(basket: BasketItem[]): QuickWorksheetSection[] {
  const nextSections: QuickWorksheetSection[] = [];
  for (const questionType of SECTION_ORDER) {
    const questionCount = basket.filter((item) => item.questionType === questionType).length;
    if (!questionCount) continue;
    nextSections.push({
      id: `section-${questionType}`,
      label: nextSectionLabel(nextSections, questionType),
      questionType,
      questionCount,
      marksPerQuestion: MARKS_DEFAULTS[questionType],
    });
  }
  return nextSections;
}

function FilterSelect({
  children,
  disabled,
  label,
  onChange,
  value,
}: {
  children: ReactNode;
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="stitch-test-config-card__field custom-select-filter">
      <span>{label}</span>
      <div className="stitch-select-wrap">
        <select
          className="stitch-select"
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          value={value}
        >
          {children}
        </select>
        <ChevronDown className="stitch-select__icon" size={16} />
      </div>
    </label>
  );
}

export default function CustomSelectFlow({
  classId,
  classLevel: defaultClassLevel,
  subject,
  onBack,
  onCreated,
}: {
  classId: string;
  classLevel: string;
  subject: string;
  onBack: () => void;
  onCreated: (worksheet: WorksheetDraft) => void;
}) {
  const stored = useMemo(() => loadStored(classId), [classId]);
  const [step, setStep] = useState<'browse' | 'marks'>(stored?.step ?? 'browse');
  const [classLevel, setClassLevel] = useState(stored?.classLevel ?? defaultClassLevel);
  const [chapter, setChapter] = useState<QuickChapterSelection | null>(stored?.chapter ?? null);
  const [conceptCode, setConceptCode] = useState(stored?.conceptCode ?? ALL_CONCEPTS_VALUE);
  const [sectionType, setSectionType] = useState<QuickSectionQuestionType>(stored?.sectionType ?? 'mcq');
  const [basket, setBasket] = useState<BasketItem[]>(stored?.basket ?? []);
  const [marksSections, setMarksSections] = useState<QuickWorksheetSection[]>(() =>
    stored?.step === 'marks' ? sectionsFromBasket(stored.basket) : [],
  );
  const [createError, setCreateError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastBrowseKey = useRef<string | undefined>(
    stored?.chapter ? `${stored.chapter.id}:${stored.conceptCode ?? ALL_CONCEPTS_VALUE}` : undefined,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(
      storageKey(classId),
      JSON.stringify({
        classLevel,
        chapter,
        conceptCode,
        sectionType,
        basket,
        step,
      } satisfies StoredCustomSelect),
    );
  }, [basket, chapter, classId, classLevel, conceptCode, sectionType, step]);

  const kbChapters = useQuery({
    queryKey: ['kb-chapters', classId, classLevel, subject],
    queryFn: () => fetchKbChapters(classId, { classLevel, subject }),
    retry: false,
  });

  const chapterOptions = useMemo(
    () =>
      (kbChapters.data ?? []).map((item) => ({
        id: item.id,
        canonicalChapterId: item.canonicalChapterId,
        documentId: item.documentId,
        chapterNumber: item.chapterNumber,
        title: item.title,
        partLabel: item.partLabel,
        bookLabel: item.bookLabel,
      })),
    [kbChapters.data],
  );

  useEffect(() => {
    if (!kbChapters.isSuccess || !chapter) return;
    if (!chapterOptions.some((option) => option.id === chapter.id)) {
      const next = nextCustomSelectOnChapterChange(null);
      setChapter(next.chapter);
      setConceptCode(next.conceptCode);
    }
  }, [chapter, chapterOptions, kbChapters.isSuccess]);

  const chapterQuery = chapter
    ? chapter.canonicalChapterId
      ? { canonicalChapterId: chapter.canonicalChapterId, chapterNumber: chapter.chapterNumber }
      : { documentId: chapter.documentId, chapterNumber: chapter.chapterNumber }
    : null;

  const kbConcepts = useQuery({
    queryKey: ['kb-concepts', classId, classLevel, subject, chapter?.canonicalChapterId ?? chapter?.id],
    queryFn: () =>
      fetchKbConcepts(classId, {
        classLevel,
        subject,
        ...chapterQuery!,
      }),
    enabled: CUSTOM_SELECT_CONCEPT_FILTER_ENABLED && Boolean(chapter && chapterQuery),
    retry: false,
  });

  const conceptItems = kbConcepts.data?.items ?? [];

  useEffect(() => {
    if (!CUSTOM_SELECT_CONCEPT_FILTER_ENABLED || !kbConcepts.isSuccess) return;
    const next = nextStoredConceptCode(conceptCode, kbConcepts.data?.items ?? []);
    if (next !== conceptCode) setConceptCode(next);
  }, [conceptCode, kbConcepts.data, kbConcepts.isSuccess]);

  const questionsQuery = useInfiniteQuery({
    queryKey: [
      'kb-browse-questions',
      classId,
      classLevel,
      subject,
      chapter?.canonicalChapterId ?? chapter?.id,
      CUSTOM_SELECT_CONCEPT_FILTER_ENABLED ? conceptCode : ALL_CONCEPTS_VALUE,
      sectionType,
    ],
    queryFn: ({ pageParam }) =>
      fetchKbQuestions(classId, {
        classLevel,
        subject,
        questionType: sectionType as CustomSelectQuestionType,
        offset: pageParam,
        limit: PAGE_SIZE,
        ...(CUSTOM_SELECT_CONCEPT_FILTER_ENABLED && conceptCode ? { concept: conceptCode } : {}),
        ...chapterQuery!,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    enabled: Boolean(chapter && chapterQuery),
    retry: false,
  });

  const sectionCounts = questionsQuery.data?.pages[0]?.sectionCounts;
  const questions = useMemo(
    () => questionsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [questionsQuery.data],
  );
  const total = questionsQuery.data?.pages[0]?.total ?? 0;

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [chapter?.id, conceptCode, sectionType]);

  useEffect(() => {
    if (!chapter || !sectionCounts) return;
    const key = `${chapter.id}:${conceptCode}`;
    const browseChanged = lastBrowseKey.current !== key;
    lastBrowseKey.current = key;
    if (!browseChanged) return;
    if ((sectionCounts[sectionType] ?? 0) > 0) return;
    const nextSection = firstSectionWithQuestions(sectionCounts);
    if (nextSection) setSectionType(nextSection);
  }, [chapter, conceptCode, sectionCounts, sectionType]);

  const selectedIds = useMemo(() => new Set(basket.map((item) => item.id)), [basket]);
  const selectedByType = useMemo(() => {
    const counts: Record<QuickSectionQuestionType, number> = {
      mcq: 0,
      very_short: 0,
      short: 0,
      long: 0,
      case_study: 0,
    };
    for (const item of basket) counts[item.questionType] += 1;
    return counts;
  }, [basket]);
  const selectedTypes = SECTION_ORDER.filter((type) => selectedByType[type] > 0);
  const typeTabsEnabled = customSelectTypeTabsEnabled(chapter);
  const conceptDisabled = customSelectConceptDisabled(chapter);

  const changeClassLevel = (nextClassLevel: string) => {
    const next = nextCustomSelectOnClassChange(nextClassLevel, classLevel, { chapter, conceptCode });
    setClassLevel(next.classLevel);
    setChapter(next.chapter);
    setConceptCode(next.conceptCode);
  };

  const changeChapter = (chapterId: string) => {
    const nextChapter = chapterOptions.find((option) => option.id === chapterId) ?? null;
    const next = nextCustomSelectOnChapterChange(nextChapter);
    setChapter(next.chapter);
    setConceptCode(next.conceptCode);
  };

  const toggleQuestion = (questionId: string, questionType: QuickSectionQuestionType) => {
    if (!chapter) return;
    setBasket((current) => {
      if (current.some((item) => item.id === questionId)) {
        return current.filter((item) => item.id !== questionId);
      }
      return [
        ...current,
        {
          id: questionId,
          questionType,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          chapterNumber: chapter.chapterNumber,
          canonicalChapterId: chapter.canonicalChapterId,
          documentId: chapter.documentId,
        },
      ];
    });
  };

  const goToMarks = () => {
    setMarksSections(sectionsFromBasket(basket));
    setCreateError(null);
    setStep('marks');
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const marksByType = Object.fromEntries(
        marksSections.map((section) => [section.questionType, section.marksPerQuestion]),
      ) as Partial<Record<QuickSectionQuestionType, number>>;
      const chapterSelections = [...new Map(basket.map((item) => [item.chapterId, item])).values()].map((item) => ({
        canonicalChapterId: item.canonicalChapterId,
        documentId: item.documentId,
        chapterNumber: item.chapterNumber,
        title: item.chapterTitle,
      }));
      return customSelectWorksheet(classId, {
        questionIds: basket.map((item) => item.id),
        marksByType,
        classLevel,
        subject,
        title: buildQuickWorksheetTitle(chapterSelections),
        chapterSelections,
      });
    },
    onSuccess: (worksheet) => {
      sessionStorage.removeItem(storageKey(classId));
      setBasket([]);
      onCreated(worksheet);
    },
    onError: (error) => {
      setCreateError(queryErrorMessage(error, 'Could not create the worksheet. Please try again.'));
    },
  });

  return (
    <section className="teacher-panel teacher-stack teacher-quick-wizard custom-select-flow">
      <div className="teacher-quick-wizard__head">
        <button
          className="teacher-button secondary"
          onClick={() => {
            if (step === 'marks') {
              setStep('browse');
              return;
            }
            onBack();
          }}
          type="button"
        >
          {step === 'marks' ? '← Back to questions' : '← Back to worksheets'}
        </button>
        <div className="teacher-meta">
          <span className="teacher-chip subtle">Class {classLevel}</span>
          <span className="teacher-chip subtle">{subject === 'Mathematics' ? 'Maths' : subject}</span>
        </div>
      </div>

      {step === 'marks' ? (
        <CustomSelectMarksStep
          creating={createMutation.isPending}
          error={createError}
          onCreate={() => createMutation.mutate()}
          onSectionsChange={setMarksSections}
          sections={marksSections}
        />
      ) : (
        <div className={`custom-select-browse${basket.length ? ' custom-select-browse--with-bucket' : ''}`}>
          <div>
            <div className="teacher-eyebrow">Custom selection</div>
            <h2>Pick questions from the bank</h2>
            <p className="teacher-muted">
              Choose a class and chapter, then add questions.
            </p>
          </div>

          <div className="custom-select-filters">
            <FilterSelect label="Class" onChange={changeClassLevel} value={classLevel}>
              {CLASS_OPTIONS.map((level) => (
                <option key={level} value={String(level)}>
                  Class {level}
                </option>
              ))}
            </FilterSelect>

            <FilterSelect
              disabled={kbChapters.isLoading}
              label="Chapter"
              onChange={changeChapter}
              value={chapter?.id ?? ''}
            >
              <option value="">
                {kbChapters.isLoading
                  ? 'Loading chapters…'
                  : chapterOptions.length
                    ? 'Select a chapter'
                    : 'No chapters found'}
              </option>
              {chapter && !chapterOptions.some((option) => option.id === chapter.id) ? (
                <option value={chapter.id}>{chapterSelectLabel(chapter)}</option>
              ) : null}
              {chapterOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {chapterSelectLabel(option)}
                </option>
              ))}
            </FilterSelect>

            {CUSTOM_SELECT_CONCEPT_FILTER_ENABLED ? (
              <FilterSelect
                disabled={conceptDisabled}
                label="Concept"
                onChange={setConceptCode}
                value={conceptCode}
              >
                <option value={ALL_CONCEPTS_VALUE}>All concepts</option>
                {conceptCode &&
                !conceptItems.some(
                  (item) => item.code === conceptCode || item.codes?.includes(conceptCode),
                ) ? (
                  <option value={conceptCode}>{kbConcepts.isLoading ? 'Loading…' : 'Selected concept'}</option>
                ) : null}
                {conceptItems.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
              </FilterSelect>
            ) : null}
          </div>

          {kbChapters.isError ? (
            <div className="teacher-stack">
              <div className="topics-empty">{kbChaptersErrorMessage(kbChapters.error)}</div>
              <button className="teacher-button secondary" onClick={() => void kbChapters.refetch()} type="button">
                Retry chapters
              </button>
            </div>
          ) : null}

          <div className="custom-select-sections" role="tablist" aria-label="Question sections">
            {SECTION_TYPE_OPTIONS.map((option) => {
              const bankCount = sectionCounts?.[option.value] ?? 0;
              const picked = selectedByType[option.value];
              return (
                <button
                  aria-label={`${CATALOG_SECTION_LABELS[option.value]}, ${bankCount} questions${picked ? `, ${picked} selected` : ''}`}
                  aria-selected={sectionType === option.value}
                  className={`custom-select-section${sectionType === option.value ? ' is-active' : ''}`}
                  disabled={!typeTabsEnabled}
                  key={option.value}
                  onClick={() => setSectionType(option.value)}
                  role="tab"
                  type="button"
                >
                  <strong>{CATALOG_SECTION_LABELS[option.value]}</strong>
                  <span className="custom-select-section__meta">
                    <span className="custom-select-section__count">{bankCount}</span>
                    {picked ? (
                      <span className="custom-select-section__picked">{picked}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="custom-select-list" ref={listRef}>
            {!chapter ? (
              <div className="topics-empty">Pick a chapter to see questions.</div>
            ) : questionsQuery.isLoading ? (
              <div className="topics-empty">Loading questions…</div>
            ) : questionsQuery.isError ? (
              <div className="teacher-stack">
                <div className="topics-empty">{queryErrorMessage(questionsQuery.error, 'Could not load questions.')}</div>
                <button className="teacher-button secondary" onClick={() => void questionsQuery.refetch()} type="button">
                  Retry
                </button>
              </div>
            ) : !questions.length ? (
              <div className="topics-empty">
                {CUSTOM_SELECT_CONCEPT_FILTER_ENABLED && conceptCode
                  ? 'No questions in this section for the selected concept.'
                  : 'No questions in this section for the selected chapter.'}
              </div>
            ) : (
              questions.map((question) => (
                <CustomSelectQuestionCard
                  key={question.id}
                  onToggle={() => toggleQuestion(question.id, question.questionType)}
                  question={question}
                  selected={selectedIds.has(question.id)}
                />
              ))
            )}
            {chapter && questions.length < total ? (
              <button
                className="teacher-button secondary"
                disabled={questionsQuery.isFetchingNextPage}
                onClick={() => void questionsQuery.fetchNextPage()}
                type="button"
              >
                {questionsQuery.isFetchingNextPage ? 'Loading more…' : `Load more (${questions.length} of ${total})`}
              </button>
            ) : null}
          </div>

          {basket.length > 0 && typeof document !== 'undefined'
            ? createPortal(
                <div className="custom-select-footer" role="region" aria-label="Selected questions">
                  <div className="custom-select-footer__meta">
                    <ListChecks aria-hidden="true" size={16} />
                    <strong>{basket.length}</strong>
                    <span>selected</span>
                    {selectedTypes.length > 1 ? (
                      <button className="custom-select-footer__clear" onClick={() => setBasket([])} type="button">
                        Clear all
                      </button>
                    ) : null}
                    <span className="custom-select-footer__chips">
                      {selectedTypes.map((type) => (
                        <span className="custom-select-footer__chip" key={type}>
                          <button
                            className="custom-select-footer__chip-label"
                            onClick={() => setSectionType(type)}
                            type="button"
                          >
                            {CATALOG_SECTION_LABELS[type]} {selectedByType[type]}
                          </button>
                          <button
                            aria-label={`Remove ${CATALOG_SECTION_LABELS[type]} selections`}
                            className="custom-select-footer__chip-remove"
                            onClick={() =>
                              setBasket((current) => current.filter((item) => item.questionType !== type))
                            }
                            type="button"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </span>
                  </div>
                  <button
                    className="teacher-button custom-select-footer__continue"
                    onClick={goToMarks}
                    type="button"
                  >
                    Continue
                  </button>
                </div>,
                document.body,
              )
            : null}
        </div>
      )}
    </section>
  );
}
