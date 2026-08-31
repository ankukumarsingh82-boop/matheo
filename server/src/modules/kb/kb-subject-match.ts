/** SQL predicate: KB `subject` matches the classroom subject, including aliases. */
export function kbSubjectMatchSql(column: string, param: string): string {
  return `(
      LOWER(${column}) = LOWER(${param})
      OR (LOWER(${param}) IN ('mathematics', 'maths', 'math') AND LOWER(${column}) IN ('mathematics', 'maths', 'math'))
      OR (LOWER(${param}) IN ('science', 'physics') AND LOWER(${column}) IN ('science', 'physics'))
    )`;
}
