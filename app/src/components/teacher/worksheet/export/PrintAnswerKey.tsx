import MathText from '../../../MathText';
import { sectionTotalMarks } from '../../../../lib/worksheet/section-builder';
import { displayQuestionContent } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetDocument } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetPaperPreset } from '../../../../lib/worksheet/worksheet-export';

export default function PrintAnswerKey({
  doc,
  preset,
}: {
  doc: WorksheetDocument;
  preset: WorksheetPaperPreset;
}) {
  let questionNumber = 1;

  return (
    <div className="ws-print-answer-key">
      <header className="ws-print-header">
        <h1>{doc.title}</h1>
        <p style={{ margin: '0.25rem 0 0', fontWeight: 500, color: '#475569' }}>Answer Key</p>
        {doc.classLevel ? <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>Class: {doc.classLevel}</p> : null}
      </header>

      <div>
        {doc.sections.map((section) => (
          <section className="ws-print-section" key={section.id}>
            {preset === 'cbse' ? <h2>{section.label}</h2> : null}
            <table>
              <thead>
                <tr>
                  <th>Q. No.</th>
                  <th>Answer</th>
                  {preset === 'cbse' ? <th>Marks</th> : null}
                </tr>
              </thead>
              <tbody>
                {section.questions.map((item) => {
                  const content = displayQuestionContent(item);
                  const num = questionNumber++;
                  const hasInternalChoice = content.meta.orBranches?.length === 2;
                  return (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }}>{num}</td>
                      <td>
                        {content.correctOption ? (
                          <strong>{content.correctOption}</strong>
                        ) : content.answer ? (
                          <MathText text={content.answer} />
                        ) : (
                          <span style={{ color: '#94a3b8' }}>—</span>
                        )}
                        {hasInternalChoice ? (
                          <span style={{ display: 'block', fontSize: '0.7rem', color: '#64748b' }}>
                            Internal choice — either (A) or (B)
                          </span>
                        ) : null}
                      </td>
                      {preset === 'cbse' ? <td>{item.marks}</td> : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {preset === 'cbse' ? (
              <p style={{ marginTop: '0.25rem', textAlign: 'right', fontSize: '0.75rem', color: '#64748b' }}>
                Section total: {sectionTotalMarks(section)} marks
              </p>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
