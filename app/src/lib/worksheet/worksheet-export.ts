export type WorksheetExportType = 'questions' | 'answer-key' | 'solutions';

export type WorksheetPaperPreset = 'assignment' | 'cbse';

export interface WorksheetPrintMeta {
  schoolName: string;
  classLabel: string;
  section: string;
  examTitle: string;
  academicSession: string;
  examDate: string;
  duration: string;
  teacherNotes: string;
  showMarks: boolean;
  showRollNo: boolean;
  showStudentName: boolean;
}

export function defaultAcademicSession(): string {
  const now = new Date();
  const year = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
}

export const DEFAULT_PRINT_META: WorksheetPrintMeta = {
  schoolName: '',
  classLabel: '',
  section: '',
  examTitle: '',
  academicSession: defaultAcademicSession(),
  examDate: '',
  duration: '2½ hours',
  teacherNotes: '',
  showMarks: true,
  showRollNo: true,
  showStudentName: false,
};

export const CBSE_SECTION_INSTRUCTIONS: Record<string, string> = {
  'section-a': 'This section has multiple choice questions. Each question carries 1 mark.',
  'section-b': 'This section has short answer questions. Each question carries 2 marks.',
  'section-c': 'This section has long answer questions. Each question carries 3 marks.',
  'section-d': 'This section has long answer questions. Each question carries 5 marks.',
};

export const CBSE_GENERAL_INSTRUCTIONS = [
  'All questions are compulsory.',
  'Read each question carefully before attempting.',
  'Marks for each question are indicated against it.',
  'Use of calculator is not permitted unless stated otherwise.',
  'Draw neat and labelled diagrams wherever required.',
];
