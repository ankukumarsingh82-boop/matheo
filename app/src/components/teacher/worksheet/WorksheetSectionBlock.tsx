import WorksheetQuestionCard, {
  applyQuestionPatch,
  type WorksheetPageAsset,
} from './WorksheetQuestionCard';
import type {
  WorksheetQuestionSnapshot,
  WorksheetSection,
} from '../../../lib/worksheet/worksheet-document';
import { displayQuestionContent } from '../../../lib/worksheet/worksheet-document';
import { sectionTotalMarks } from '../../../lib/worksheet/section-builder';

type WorksheetSectionBlockProps = {
  classId: string;
  worksheetId: string;
  section: WorksheetSection;
  startQuestionNumber: number;
  isEditing: boolean;
  pageAssets?: WorksheetPageAsset[];
  onSectionChange: (patch: Partial<WorksheetSection>) => void;
  onQuestionChange: (questionIndex: number, patch: Partial<WorksheetQuestionSnapshot>) => void;
  onAiAccept: (questionIndex: number, suggested: WorksheetQuestionSnapshot) => void;
  onReorder: (from: number, to: number) => void;
};

function caseStudyParentNumber(originalQuestionNumber?: string): string | null {
  if (!originalQuestionNumber) return null;
  const match = originalQuestionNumber.match(/^(\d+)/);
  return match ? match[1] : originalQuestionNumber;
}

export default function WorksheetSectionBlock({
  classId,
  worksheetId,
  section,
  startQuestionNumber,
  isEditing,
  pageAssets = [],
  onSectionChange,
  onQuestionChange,
  onAiAccept,
  onReorder,
}: WorksheetSectionBlockProps) {
  const total = sectionTotalMarks(section);
  const count = section.questions.length;
  const firstMarks = section.questions[0]?.marks;
  const marksUniform =
    count > 0 && section.questions.every((question) => question.marks === firstMarks);

  return (
    <section className="ws-section">
      {isEditing ? (
        <input
          className="ws-section__title-input"
          value={section.label}
          onChange={(event) => onSectionChange({ label: event.target.value })}
        />
      ) : (
        <h3 className="ws-section__title">{section.label}</h3>
      )}
      <p className="ws-section__marks">
        {marksUniform
          ? `${count} × ${firstMarks ?? section.marksPerQuestion} = ${total} marks`
          : `${count} questions · ${total} marks`}
      </p>
      <div className="ws-section">
        {section.questions.map((question, questionIndex) => {
          const content = displayQuestionContent(question);
          const previous =
            questionIndex > 0 ? displayQuestionContent(section.questions[questionIndex - 1]) : null;
          const showPassage =
            !!content.meta.passage && content.meta.passage !== previous?.meta.passage;
          const parentNumber = caseStudyParentNumber(content.meta.originalQuestionNumber);
          const previousParent = previous
            ? caseStudyParentNumber(previous.meta.originalQuestionNumber)
            : null;
          const showCaseStudyHeader =
            !!content.meta.passage &&
            !!parentNumber &&
            parentNumber !== previousParent;

          return (
            <div
              className={showCaseStudyHeader ? 'ws-case-study-group' : undefined}
              key={question.id}
            >
              {showCaseStudyHeader ? (
                <div className="ws-case-study-group__label">Case study — Question {parentNumber}</div>
              ) : null}
              <WorksheetQuestionCard
                canMoveDown={questionIndex < section.questions.length - 1}
                canMoveUp={questionIndex > 0}
                classId={classId}
                isEditing={isEditing}
                item={question}
                key={question.id}
                number={startQuestionNumber + questionIndex}
                onAiAccept={(suggested) => onAiAccept(questionIndex, suggested)}
                onChange={(patch) => onQuestionChange(questionIndex, patch)}
                onMoveDown={() => onReorder(questionIndex, questionIndex + 1)}
                onMoveUp={() => onReorder(questionIndex, questionIndex - 1)}
                pageAssets={pageAssets}
                showPassage={showPassage}
                worksheetId={worksheetId}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export { applyQuestionPatch };
