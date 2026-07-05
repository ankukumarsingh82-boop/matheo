import WorksheetQuestionCard, { applyQuestionPatch } from './WorksheetQuestionCard';
import type {
  WorksheetQuestionSnapshot,
  WorksheetSection,
} from '../../../lib/worksheet/worksheet-document';
import { sectionTotalMarks } from '../../../lib/worksheet/section-builder';

type WorksheetSectionBlockProps = {
  classId: string;
  worksheetId: string;
  section: WorksheetSection;
  startQuestionNumber: number;
  isEditing: boolean;
  onSectionChange: (patch: Partial<WorksheetSection>) => void;
  onQuestionChange: (questionIndex: number, patch: Partial<WorksheetQuestionSnapshot>) => void;
  onAiAccept: (questionIndex: number, suggested: WorksheetQuestionSnapshot) => void;
  onReorder: (from: number, to: number) => void;
};

export default function WorksheetSectionBlock({
  classId,
  worksheetId,
  section,
  startQuestionNumber,
  isEditing,
  onSectionChange,
  onQuestionChange,
  onAiAccept,
  onReorder,
}: WorksheetSectionBlockProps) {
  const total = sectionTotalMarks(section);
  const count = section.questions.length;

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
        {count} × {section.marksPerQuestion} = {total} marks
      </p>
      <div className="ws-section">
        {section.questions.map((question, questionIndex) => (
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
            worksheetId={worksheetId}
          />
        ))}
      </div>
    </section>
  );
}

export { applyQuestionPatch };
