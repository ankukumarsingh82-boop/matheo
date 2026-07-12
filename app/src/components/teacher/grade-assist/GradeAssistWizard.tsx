import { useState } from 'react';
import { GradeAssistStepExtract } from './GradeAssistStepExtract';
import { GradeAssistStepMarks } from './GradeAssistStepMarks';
import { GradeAssistStepMark } from './GradeAssistStepMark';
import type { GradeAssistExtractedQuestion, GradeAssistMarkRow } from '../../../lib/grade-assist/types';

type WizardStep = 1 | 2 | 3;

type GradeAssistWizardProps = {
  classId: string;
  correctorReady: boolean;
};

export function GradeAssistWizard({ classId, correctorReady }: GradeAssistWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [questions, setQuestions] = useState<GradeAssistExtractedQuestion[]>([]);
  const [marks, setMarks] = useState<GradeAssistMarkRow[]>([]);

  const restart = () => {
    setStep(1);
    setQuestions([]);
    setMarks([]);
  };

  if (!correctorReady) {
    return (
      <section className="teacher-panel teacher-stack">
        <h2>Grade Assist is temporarily unavailable</h2>
        <p className="teacher-muted">
          The AI grading service is not reachable right now. Please try again in a few minutes.
        </p>
      </section>
    );
  }

  return (
    <div className="teacher-grade-assist">
      <ol className="teacher-grade-assist__steps" aria-label="Grade Assist progress">
        {[
          { id: 1, label: 'Question paper' },
          { id: 2, label: 'Max marks' },
          { id: 3, label: 'Answer sheets' },
        ].map((item) => (
          <li
            className={[
              'teacher-grade-assist__step',
              step === item.id ? 'teacher-grade-assist__step--active' : '',
              step > item.id ? 'teacher-grade-assist__step--done' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            key={item.id}
          >
            <span>{item.id}</span>
            {item.label}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <GradeAssistStepExtract
          classId={classId}
          onComplete={(nextQuestions) => {
            setQuestions(nextQuestions);
            setStep(2);
          }}
        />
      ) : null}

      {step === 2 ? (
        <GradeAssistStepMarks
          onBack={() => setStep(1)}
          onComplete={(nextMarks) => {
            setMarks(nextMarks);
            setStep(3);
          }}
          questions={questions}
        />
      ) : null}

      {step === 3 ? (
        <GradeAssistStepMark
          classId={classId}
          marks={marks}
          onBack={() => setStep(2)}
          onRestart={restart}
          questions={questions}
        />
      ) : null}
    </div>
  );
}
