import { bloomSortValue } from './candidate-ranker';
import type { QuickWorksheetQuestion } from './types';

export function orderQuestionsByBloom(questions: QuickWorksheetQuestion[]): QuickWorksheetQuestion[] {
  return [...questions].sort(
    (a, b) => bloomSortValue(a.bloomLevel) - bloomSortValue(b.bloomLevel),
  );
}
