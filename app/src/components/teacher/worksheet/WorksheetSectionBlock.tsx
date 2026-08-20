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
import type { WorksheetQuestion } from '../../../lib/queries';

type DiagramMetaSavedPayload = {
  questionId: string;
  question: WorksheetQuestion;
  diagramImageUrls: string[];
};

type WorksheetSectionBlockProps = {
  classId: string;
  worksheetId: string;
  section: WorksheetSection;
  startQuestionNumber: number;
  globalEditing: boolean;
  canMutate: boolean;
  editingQuestionId: string | null;
  saving?: boolean;
  allowDiagramAttach?: boolean;
  pageAssets?: WorksheetPageAsset[];
  onSectionChange: (patch: Partial<WorksheetSection>) => void;
  onQuestionChange: (questionIndex: number, patch: Partial<WorksheetQuestionSnapshot>) => void;
  onMarksCommit?: (questionIndex: number, marks: number) => void;
  onAiAccept: (questionIndex: number, suggested: WorksheetQuestionSnapshot) => void;
  onReorder: (from: number, to: number) => void;
  onStartEditQuestion: (questionId: string) => void;
  onSaveEditQuestion: () => void;
  onCancelEditQuestion: () => void;
  onRemoveQuestion: (questionIndex: number) => void;
  onDiagramMetaSaved?: (questionIndex: number, payload: DiagramMetaSavedPayload) => void;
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
  globalEditing,
  canMutate,
  editingQuestionId,
  saving = false,
  allowDiagramAttach = true,
  pageAssets = [],
  onSectionChange,
  onQuestionChange,
  onMarksCommit,
  onAiAccept,
  onReorder,
  onStartEditQuestion,
  onSaveEditQuestion,
  onCancelEditQuestion,
  onRemoveQuestion,
  onDiagramMetaSaved,
}: WorksheetSectionBlockProps) {
  const total = sectionTotalMarks(section);
  const count = section.questions.length;
  const firstMarks = section.questions[0]?.marks;
  const marksUniform =
    count > 0 && section.questions.every((question) => question.marks === firstMarks);

  return (
    <section className="ws-section">
      {globalEditing ? (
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
            parentNumber !== previousParent &&
            !(
              content.questionType === 'case_study' &&
              (content.subParts?.length ?? 0) > 0
            );
          const isEditing = globalEditing || question.id === editingQuestionId;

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
                canMutate={canMutate}
                classId={classId}
                globalEditing={globalEditing}
                isEditing={isEditing}
                item={question}
                number={startQuestionNumber + questionIndex}
                onAiAccept={(suggested) => onAiAccept(questionIndex, suggested)}
                onCancelEdit={onCancelEditQuestion}
                onChange={(patch) => onQuestionChange(questionIndex, patch)}
                onMarksCommit={(marks) => onMarksCommit?.(questionIndex, marks)}
                onMoveDown={() => onReorder(questionIndex, questionIndex + 1)}
                onMoveUp={() => onReorder(questionIndex, questionIndex - 1)}
                onRemove={() => onRemoveQuestion(questionIndex)}
                onDiagramMetaSaved={(payload) => onDiagramMetaSaved?.(questionIndex, payload)}
                onSaveEdit={onSaveEditQuestion}
                onStartEdit={() => onStartEditQuestion(question.id)}
                allowDiagramAttach={allowDiagramAttach}
                pageAssets={pageAssets}
                saving={saving}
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
