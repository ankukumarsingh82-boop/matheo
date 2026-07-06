import { Check } from 'lucide-react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { QuickDifficulty } from '../../../lib/worksheet/section-presets';
import { fetchKbChapters } from '../../../lib/queries';

export type QuickChapterSelection = {
  id: string;
  documentId: string;
  chapterNumber: number;
  title: string;
  partLabel?: string;
  bookLabel?: string;
};

export type QuickTopicsState = {
  classLevel: string;
  subject: string;
  difficulty: QuickDifficulty;
  chapterSelections: QuickChapterSelection[];
  bookTitle: string;
};

function kbChaptersErrorMessage(error: unknown) {
  const response = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })?.response?.data;
  const message = response?.error?.message ?? response?.message ?? (error as Error)?.message;
  return typeof message === 'string' && message.trim()
    ? message.trim()
    : 'Could not load chapters from your question bank. Please try again.';
}

const CLASS_OPTIONS = [7, 8, 9, 10, 11, 12] as const;

const SUBJECT_OPTIONS = [
  { value: 'Mathematics', label: 'Maths' },
  { value: 'Science', label: 'Science' },
] as const;

const LEVEL_OPTIONS: Array<{ value: QuickDifficulty; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'mixed', label: 'Mixed' },
];

function TopicPillGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="topics-field">
      <span className="topics-field__label">{label}</span>
      <div className="topics-pill-row" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            className={`topics-pill${value === option.value ? ' is-active' : ''}`}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function TopicsStep({
  classId,
  value,
  onChange,
  onContinue,
}: {
  classId: string;
  value: QuickTopicsState;
  onChange: (next: QuickTopicsState) => void;
  onContinue: () => void;
}) {
  const kbChapters = useQuery({
    queryKey: ['kb-chapters', classId, value.classLevel, value.subject],
    queryFn: () => fetchKbChapters(classId, { classLevel: value.classLevel, subject: value.subject }),
    retry: false,
  });

  const chapterOptions = useMemo(
    () =>
      (kbChapters.data ?? []).map((chapter) => ({
        id: chapter.id,
        documentId: chapter.documentId,
        chapterNumber: chapter.chapterNumber,
        title: chapter.title,
        partLabel: chapter.partLabel,
        bookLabel: chapter.bookLabel,
        questionCount: chapter.questionCount,
      })),
    [kbChapters.data],
  );

  const selectedIds = useMemo(
    () => new Set(value.chapterSelections.map((chapter) => chapter.id)),
    [value.chapterSelections],
  );

  const canContinue = value.chapterSelections.length > 0 && !kbChapters.isLoading && !kbChapters.isError;

  const resetTopics = (patch: Partial<Pick<QuickTopicsState, 'classLevel' | 'subject' | 'difficulty'>>) => {
    onChange({
      ...value,
      ...patch,
      chapterSelections: [],
      bookTitle: '',
    });
  };

  const toggleChapter = (chapter: (typeof chapterOptions)[number]) => {
    const exists = selectedIds.has(chapter.id);
    const nextSelections = exists
      ? value.chapterSelections.filter((item) => item.id !== chapter.id)
      : [
          ...value.chapterSelections,
          {
            id: chapter.id,
            documentId: chapter.documentId,
            chapterNumber: chapter.chapterNumber,
            title: chapter.title,
            partLabel: chapter.partLabel,
            bookLabel: chapter.bookLabel,
          },
        ].sort((left, right) => {
          const partOrder = (label?: string) => (label === 'Part II' ? 2 : 1);
          const partDiff = partOrder(left.partLabel) - partOrder(right.partLabel);
          if (partDiff !== 0) return partDiff;
          return left.chapterNumber - right.chapterNumber;
        });

    const bookTitle =
      nextSelections.length === 1
        ? nextSelections[0].bookLabel ?? nextSelections[0].title
        : `Class ${value.classLevel} ${value.subject}`;

    onChange({
      ...value,
      chapterSelections: nextSelections,
      bookTitle,
    });
  };

  return (
    <div className="topics-step">
      <header className="topics-step__header">
        <h2>What should this worksheet cover?</h2>
      </header>

      <div className="topics-step__filters">
        <TopicPillGroup
          label="Class"
          onChange={(classLevel) => resetTopics({ classLevel })}
          options={CLASS_OPTIONS.map((level) => ({ value: String(level), label: `Class ${level}` }))}
          value={value.classLevel}
        />
        <TopicPillGroup
          label="Subject"
          onChange={(subject) => resetTopics({ subject })}
          options={SUBJECT_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          value={value.subject}
        />
        <TopicPillGroup
          label="Level"
          onChange={(difficulty) => onChange({ ...value, difficulty })}
          options={LEVEL_OPTIONS}
          value={value.difficulty}
        />
      </div>

      <div className="topics-field topics-field--chapters">
        <div className="topics-field__head">
          <span className="topics-field__label">Chapters</span>
          <span className="topics-field__hint">
            {value.chapterSelections.length
              ? `${value.chapterSelections.length} selected`
              : 'Select one or more chapters'}
          </span>
        </div>

        {kbChapters.isLoading ? (
          <div className="topics-chapter-grid topics-chapter-grid--loading">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="topics-chapter-card topics-chapter-card--skeleton" key={index} />
            ))}
          </div>
        ) : null}

        {!kbChapters.isLoading ? (
          chapterOptions.length ? (
            <div className="topics-chapter-grid">
              {chapterOptions.map((chapter) => {
                const selected = selectedIds.has(chapter.id);
                return (
                  <button
                    className={`topics-chapter-card${selected ? ' is-selected' : ''}`}
                    key={chapter.id}
                    onClick={() => toggleChapter(chapter)}
                    type="button"
                  >
                    <span className="topics-chapter-card__index">{chapter.chapterNumber}</span>
                    <span className="topics-chapter-card__body">
                      <strong>{chapter.title}</strong>
                      {chapter.partLabel ? <span>{chapter.partLabel}</span> : null}
                    </span>
                    <span className="topics-chapter-card__check" aria-hidden="true">
                      {selected ? <Check size={16} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="topics-empty">
              {kbChapters.isError
                ? kbChaptersErrorMessage(kbChapters.error)
                : 'No chapters found for this class and subject.'}
            </div>
          )
        ) : null}
      </div>

      <footer className="topics-step__footer">
        <button
          className="teacher-button topics-step__continue"
          disabled={!canContinue}
          onClick={onContinue}
          title={!canContinue ? 'Select at least one chapter to continue' : undefined}
          type="button"
        >
          Continue to sections
        </button>
      </footer>
    </div>
  );
}
