import { kbSubjectMatchSql } from './kb-subject-match';

describe('kbSubjectMatchSql', () => {
  const sql = kbSubjectMatchSql('q.subject', '$2');

  it('aliases Science and Physics in both directions', () => {
    expect(sql).toContain("'science', 'physics'");
    expect(sql).toMatch(/LOWER\(\$2\) IN \('science', 'physics'\)/);
    expect(sql).toMatch(/LOWER\(q\.subject\) IN \('science', 'physics'\)/);
  });

  it('keeps mathematics aliases', () => {
    expect(sql).toContain("'mathematics', 'maths', 'math'");
  });
});
