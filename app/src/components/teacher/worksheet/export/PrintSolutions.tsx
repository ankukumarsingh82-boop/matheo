import MathText from '../../../MathText';
import { prepareSolutionSteps } from '../../../../lib/worksheet/normalize-solution';
import { displayQuestionContent } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetDocument } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetPaperPreset } from '../../../../lib/worksheet/worksheet-export';

export default function PrintSolutions({
  doc,
  preset,
}: {
  doc: WorksheetDocument;
  preset: WorksheetPaperPreset;
}) {
  let questionNumber = 1;

  return (
    <div>
      <header className="ws-print-header">
        <h1>{doc.title}</h1>
        <p style={{ margin: '0.25rem 0 0', fontWeight: 500, color: '#475569' }}>Solutions (Teacher copy)</p>
        {doc.classLevel ? <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>Class: {doc.classLevel}</p> : null}
      </header>

      <div>
        {doc.sections.map((section) => (
          <section className="ws-print-section" key={section.id}>
            {preset === 'cbse' ? <h2>{section.label}</h2> : null}
            {section.questions.map((item) => {
              const content = displayQuestionContent(item);
              const num = questionNumber++;
              const steps = prepareSolutionSteps(content.solutionSteps ?? []);
              const orBranches =
                content.meta.orBranches?.length === 2 ? content.meta.orBranches : undefined;

              return (
                <article className="worksheet-print-question" key={item.id}>
                  <p style={{ fontWeight: 600 }}>
                    Question {num}
                    {orBranches ? (
                      <span style={{ marginLeft: '0.35rem', fontWeight: 400, fontSize: '0.75rem', color: '#64748b' }}>
                        (internal choice — solutions for (A) and (B))
                      </span>
                    ) : null}
                    <span style={{ marginLeft: '0.25rem', fontWeight: 400, color: '#64748b' }}>[{item.marks}]</span>
                  </p>
                  {orBranches ? (
                    <div style={{ marginTop: '0.25rem' }}>
                      <span className="ws-or-choice">
                        <span className="ws-or-choice__branch">
                          <strong>({orBranches[0].label}) </strong>
                          <MathText text={orBranches[0].text} />
                        </span>
                        <span className="ws-or-choice__divider">
                          <span>OR</span>
                        </span>
                        <span className="ws-or-choice__branch">
                          <strong>({orBranches[1].label}) </strong>
                          <MathText text={orBranches[1].text} />
                        </span>
                      </span>
                    </div>
                  ) : (
                    <div style={{ marginTop: '0.25rem' }}>
                      <MathText text={content.body} />
                    </div>
                  )}

                  {steps.length > 0 ? (
                    <ol className="ws-print-solution-steps">
                      {steps.map((step, index) => (
                        <li key={index}>
                          <MathText text={step} />
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p style={{ marginTop: '0.5rem', fontSize: '0.75rem', fontStyle: 'italic', color: '#64748b' }}>
                      No worked solution steps available.
                    </p>
                  )}

                  <p className="ws-print-solution-final">
                    <strong>Final answer: </strong>
                    {content.correctOption ? (
                      <strong>{content.correctOption}</strong>
                    ) : content.answer ? (
                      <MathText text={content.answer} />
                    ) : (
                      '—'
                    )}
                  </p>
                </article>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
