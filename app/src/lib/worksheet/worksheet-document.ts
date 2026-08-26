export type WorksheetQuestionSource = 'kb' | 'generated';

export type WorksheetQuestionType = 'mcq' | 'short_answer' | 'long_answer' | 'case_study';

export interface WorksheetQuestionOption {
  key: string;
  text: string;
}

export interface WorksheetQuestionMeta {
  documentId?: string;
  chapterNumber?: number;
  sourceBook?: string;
  questionNumber?: string;
  originalQuestionNumber?: string;
  extractionConfidence?: number;
  passage?: string;
  /** Internal choice ("OR"): two alternatives, student answers either for the same marks. */
  orBranches?: Array<{ label: string; text: string; subParts?: string[] }>;
  validationIssues?: string[];
  needsDiagram?: boolean;
  diagramText?: string;
  diagramSvg?: string;
  diagramImageUrls?: string[];
  diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
  diagrams?: Array<{
    label?: string | null;
    diagramText?: string;
    diagramSvg?: string | null;
    diagramImageUrl?: string | null;
    diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
    assetId?: string | null;
    lowConfidence?: boolean;
  }>;
}

export type CaseStudySubPart = {
  body: string;
  questionNumber?: string;
  marks?: number;
};

export interface WorksheetQuestionSnapshot {
  id: string;
  source: WorksheetQuestionSource;
  body: string;
  questionType: WorksheetQuestionType;
  options?: WorksheetQuestionOption[];
  correctOption?: string;
  answer?: string;
  solutionSteps?: string[];
  subParts?: CaseStudySubPart[];
  marks?: number;
  meta: WorksheetQuestionMeta;
}

export interface WorksheetQuestionItem {
  id: string;
  source: WorksheetQuestionSource;
  originalContent: WorksheetQuestionSnapshot;
  editedContent?: WorksheetQuestionSnapshot;
  marks: number;
  order: number;
}

export interface WorksheetSection {
  id: string;
  label: string;
  marksPerQuestion: number;
  questions: WorksheetQuestionItem[];
}

export interface WorksheetDocument {
  id: string;
  title: string;
  classLevel?: string | null;
  subject?: string | null;
  instructions?: string | null;
  sections: WorksheetSection[];
  createdAt: string;
  updatedAt: string;
}

export function displayQuestionContent(item: WorksheetQuestionItem): WorksheetQuestionSnapshot {
  return item.editedContent ?? item.originalContent;
}

/** Drop a question from the document, renumber orders, and remove empty sections. */
export function removeQuestionFromDocument(
  doc: WorksheetDocument,
  sectionIndex: number,
  questionIndex: number,
): WorksheetDocument {
  const sections = doc.sections
    .map((section, index) => {
      if (index !== sectionIndex) return section;
      const questions = section.questions
        .filter((_, qIndex) => qIndex !== questionIndex)
        .map((question, order) => ({ ...question, order }));
      return { ...section, questions };
    })
    .filter((section) => section.questions.length > 0);
  return { ...doc, sections };
}
