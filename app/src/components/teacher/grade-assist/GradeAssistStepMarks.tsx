import { useMemo, useState } from 'react';
import CorrectorMathText from '../../CorrectorMathText';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildDefaultMarks, inferQuestionType } from '../../../lib/grade-assist/marks';
import type { GradeAssistExtractedQuestion, GradeAssistMarkRow } from '../../../lib/grade-assist/types';

type GradeAssistStepMarksProps = {
  questions: GradeAssistExtractedQuestion[];
  onBack: () => void;
  onComplete: (marks: GradeAssistMarkRow[]) => void;
};

export function GradeAssistStepMarks({ questions, onBack, onComplete }: GradeAssistStepMarksProps) {
  const [marks, setMarks] = useState<GradeAssistMarkRow[]>(() => buildDefaultMarks(questions));

  const totalMarks = useMemo(
    () => marks.reduce((sum, row) => sum + (Number.isFinite(row.maxMarks) ? row.maxMarks : 0), 0),
    [marks],
  );

  const updateMark = (questionNumber: string, value: string) => {
    const parsed = Number.parseFloat(value);
    setMarks((rows) =>
      rows.map((row) =>
        row.questionNumber === questionNumber
          ? { ...row, maxMarks: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 }
          : row,
      ),
    );
  };

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Step 2 — Set max marks</h2>
          <p className="teacher-muted">
            Defaults are 1 mark for MCQs and 5 for other questions. Adjust any row before grading.
          </p>
        </div>
        <strong>{totalMarks} total marks</strong>
      </div>

      <div className="teacher-grade-assist-marks">
        {questions.map((question) => {
          const row = marks.find((entry) => entry.questionNumber === question.questionNumber);
          const typeLabel = inferQuestionType(question);
          return (
            <article className="teacher-grade-assist-marks__row" key={question.questionNumber}>
              <div className="teacher-grade-assist-marks__question">
                <span className="teacher-grade-assist-marks__num">Q{question.questionNumber}</span>
                <span className="teacher-grade-assist-marks__type">{typeLabel}</span>
                <CorrectorMathText mode="block" text={question.question} />
              </div>
              <label className="teacher-grade-assist-marks__input">
                <span>Max marks</span>
                <Input
                  inputMode="decimal"
                  min={0}
                  onChange={(event) => updateMark(question.questionNumber, event.target.value)}
                  step="0.5"
                  type="number"
                  value={row?.maxMarks ?? 0}
                />
              </label>
            </article>
          );
        })}
      </div>

      <div className="teacher-inline-actions">
        <Button onClick={onBack} type="button" variant="outline">
          Back
        </Button>
        <Button
          disabled={!marks.length || totalMarks <= 0}
          onClick={() => onComplete(marks)}
          type="button"
        >
          Continue to answer sheets
        </Button>
      </div>
    </section>
  );
}
