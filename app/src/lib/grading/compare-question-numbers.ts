/** Numeric-aware order so "2" comes before "10". */
export function compareQuestionNumbers(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function sortByQuestionNumber<T extends { questionNumber: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => compareQuestionNumbers(a.questionNumber, b.questionNumber));
}
