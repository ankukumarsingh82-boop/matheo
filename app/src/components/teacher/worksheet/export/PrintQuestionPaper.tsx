import MathText from '../../../MathText';
import AuthBlobImage from '../../../AuthBlobImage';
import { sectionTotalMarks } from '../../../../lib/worksheet/section-builder';
import { displayQuestionContent } from '../../../../lib/worksheet/worksheet-document';
import type { WorksheetPaperPreset, WorksheetPrintMeta } from '../../../../lib/worksheet/worksheet-export';
import { CBSE_SECTION_INSTRUCTIONS } from '../../../../lib/worksheet/worksheet-export';
import type { WorksheetSection } from '../../../../lib/worksheet/worksheet-document';

export default function PrintQuestionPaper({
  sections,
  preset,
  meta,
}: {
  sections: WorksheetSection[];
  preset: WorksheetPaperPreset;
  meta: WorksheetPrintMeta;
}) {
  let questionNumber = 1;
  const flatNumbering = preset === 'assignment';

  return (
    <div>
      {sections.map((section) => (
        <section className="worksheet-print-section ws-print-section" key={section.id}>
          {!flatNumbering ? (
            <>
              <h2>{section.label}</h2>
              {preset === 'cbse' && CBSE_SECTION_INSTRUCTIONS[section.id] ? (
                <p className="ws-print-section__hint ws-print-section__hint--italic">
                  {CBSE_SECTION_INSTRUCTIONS[section.id]}
                </p>
              ) : null}
              {preset === 'cbse' ? (
                <p className="ws-print-section__hint">
                  ({section.questions.length} question
                  {section.questions.length === 1 ? '' : 's'} × {section.marksPerQuestion} ={' '}
                  {sectionTotalMarks(section)} marks)
                </p>
              ) : null}
            </>
          ) : null}

          <div>
            {section.questions.map((item) => {
              const content = displayQuestionContent(item);
              const num = questionNumber++;
              const orBranches =
                content.meta.orBranches?.length === 2 ? content.meta.orBranches : undefined;
              return (
                <article className="worksheet-print-question" key={item.id}>
                  <div>
                    <strong>{num}.</strong>{' '}
                    {orBranches ? (
                      <span className="ws-or-choice">
                        <span className="ws-or-choice__branch">
                          <MathText text={orBranches[0].text} />
                        </span>
                        <span className="ws-or-choice__divider">
                          <span>OR</span>
                        </span>
                        <span className="ws-or-choice__branch">
                          <MathText text={orBranches[1].text} />
                        </span>
                      </span>
                    ) : (
                      <MathText text={content.body} />
                    )}
                    {(preset === 'cbse' || meta.showMarks) ? (
                      <span style={{ marginLeft: '0.25rem', color: '#64748b' }}>[{item.marks}]</span>
                    ) : null}
                  </div>

                  {content.meta.diagrams && content.meta.diagrams.length > 0 ? (
                    <div className="ws-diagrams">
                      {content.meta.diagrams.map((diagram, index) => {
                        const imageUrl =
                          diagram.diagramImageUrl || content.meta.diagramImageUrls?.[index];
                        if (!imageUrl) return null;
                        return (
                          <div className="ws-diagrams__item" key={`${diagram.label ?? 'd'}-${index}`}>
                            {diagram.label ? (
                              <p className="ws-diagrams__label">{diagram.label}</p>
                            ) : null}
                            <AuthBlobImage
                              alt={diagram.label ? `Diagram ${diagram.label}` : 'Question diagram'}
                              className="ws-diagram ws-diagram--image"
                              src={imageUrl}
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : content.meta.diagramImageUrls?.[0] ? (
                    <div className="ws-diagrams">
                      {content.meta.diagramImageUrls.map((src, index) => (
                        <AuthBlobImage
                          alt="Question diagram"
                          className="ws-diagram ws-diagram--image"
                          key={`${src}-${index}`}
                          src={src}
                        />
                      ))}
                    </div>
                  ) : null}

                  {content.options && content.options.length > 0 ? (
                    <ul className="ws-print-options">
                      {content.options.map((option) => (
                        <li key={option.key}>
                          <strong>{option.key})</strong> <MathText text={option.text} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
