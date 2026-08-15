import MathText from '../MathText';
import DiagramSvg from '../worksheet/DiagramSvg';
import AuthBlobImage from '../AuthBlobImage';
import { parseWorksheetQuestionOptions } from '../../lib/worksheet/parse-question-options';
import '../../styles/worksheet-ui.css';

export type StudentAssignmentQuestion = {
  position: number;
  kind: string;
  prompt: string;
  marks: number | null;
  sourceLabel: string | null;
  questionType: string | null;
  sectionLabel: string | null;
  options: Array<{ key: string; text: string }>;
  subParts?: Array<{ body: string; questionNumber?: string; marks?: number }>;
  orBranches?: Array<{ label: string; text: string }>;
  diagramSvg?: string | null;
  diagramText?: string | null;
  diagramImageUrls?: string[];
  diagrams?: Array<{
    label?: string | null;
    diagramText?: string;
    diagramSvg?: string | null;
    diagramImageUrl?: string | null;
    diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
  }>;
};

function resolveQuestionOptions(question: StudentAssignmentQuestion) {
  if (question.options?.length) return question.options;
  return parseWorksheetQuestionOptions(
    null,
    question.prompt,
    question.questionType ?? question.kind,
    question.kind,
  ) ?? [];
}

function assignmentIntro(instructions: string, questions: StudentAssignmentQuestion[]) {
  if (!questions.length) return instructions;
  const match = instructions.match(/^([\s\S]*?)(?:\n\n\d+\.\s)/);
  if (match?.[1]?.trim()) return match[1].trim();
  const firstBlock = instructions.split('\n\n')[0]?.trim();
  return firstBlock || instructions;
}

export default function StudentAssignmentQuestions({
  instructions,
  questions,
}: {
  instructions: string;
  questions: StudentAssignmentQuestion[];
}) {
  if (!questions.length) {
    return instructions.trim() ? (
      <div className="student-assignment-questions__intro">
        <MathText text={instructions} />
      </div>
    ) : null;
  }

  const intro = assignmentIntro(instructions, questions);
  let lastSectionLabel: string | null = null;

  return (
    <div className="student-assignment-questions">
      {intro ? (
        <div className="student-assignment-questions__intro">
          <MathText text={intro} />
        </div>
      ) : null}

      <ol className="student-assignment-questions__list">
        {questions.map((question) => {
          const showSection =
            question.sectionLabel && question.sectionLabel !== lastSectionLabel;
          if (showSection) lastSectionLabel = question.sectionLabel;
          const options = resolveQuestionOptions(question);
          const orBranches =
            question.orBranches?.length === 2 ? question.orBranches : undefined;

          return (
            <li className="student-assignment-questions__item" key={question.position}>
              {showSection ? (
                <p className="student-assignment-questions__section">{question.sectionLabel}</p>
              ) : null}
              <div className="student-assignment-questions__prompt">
                <span className="student-assignment-questions__number">{question.position + 1}.</span>
                {orBranches ? (
                  <span className="ws-or-choice">
                    <span className="ws-or-choice__branch">
                      <MathText text={orBranches[0].text} />
                    </span>
                    <span aria-label="or" className="ws-or-choice__divider">
                      <span>OR</span>
                    </span>
                    <span className="ws-or-choice__branch">
                      <MathText text={orBranches[1].text} />
                    </span>
                  </span>
                ) : (
                  <MathText text={question.prompt} />
                )}
                {question.marks != null ? (
                  <span className="student-assignment-questions__marks">[{question.marks}]</span>
                ) : null}
              </div>
              {question.subParts && question.subParts.length > 0 ? (
                <ul className="student-assignment-questions__subparts">
                  {question.subParts.map((part, partIndex) => (
                    <li key={`${part.questionNumber ?? partIndex}-${partIndex}`}>
                      <strong>{part.questionNumber ?? `(${partIndex + 1})`}</strong>{' '}
                      <MathText text={part.body} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {question.diagrams && question.diagrams.length > 0 ? (
                <div className="ws-diagrams">
                  {question.diagrams.map((diagram, index) => {
                    const imageUrl =
                      diagram.diagramImageUrl || question.diagramImageUrls?.[index] || null;
                    return (
                      <div className="ws-diagrams__item" key={`${diagram.label ?? 'd'}-${index}`}>
                        {diagram.label ? (
                          <p className="ws-diagrams__label">{diagram.label}</p>
                        ) : null}
                        {imageUrl ? (
                          <AuthBlobImage
                            alt={diagram.label ? `Diagram ${diagram.label}` : 'Question diagram'}
                            className="ws-diagram ws-diagram--image"
                            src={imageUrl}
                          />
                        ) : diagram.diagramSvg ? (
                          <DiagramSvg
                            className="ws-diagram ws-diagram--student"
                            svg={diagram.diagramSvg}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : question.diagramImageUrls?.[0] ? (
                <AuthBlobImage
                  alt="Question diagram"
                  className="ws-diagram ws-diagram--image"
                  src={question.diagramImageUrls[0]}
                />
              ) : question.diagramSvg ? (
                <DiagramSvg className="ws-diagram ws-diagram--student" svg={question.diagramSvg} />
              ) : null}
              {orBranches ? null : options.length > 0 ? (
                <ul className="student-assignment-questions__options">
                  {options.map((option) => (
                    <li key={option.key}>
                      <strong>{option.key}.</strong> <MathText text={option.text} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
