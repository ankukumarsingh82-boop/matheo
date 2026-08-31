import { Injectable } from '@nestjs/common';
import { KbDbProvider } from './kb-db.provider';
import type { KbCanonicalChapter, KbChapterSelection } from './kb.types';

const ACTIVE_QUESTION_FILTER = `(q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'))`;

@Injectable()
export class KbQuickCanonicalRepository {
  private tablesReady: boolean | null = null;

  constructor(private readonly kbDb: KbDbProvider) {}

  async hasQuickCanonicalTables(): Promise<boolean> {
    if (!this.kbDb.isEnabled()) return false;
    if (this.tablesReady !== null) return this.tablesReady;
    const rows = await this.kbDb.query<{ regclass: string | null }>(
      `SELECT to_regclass('public.quick_canonical_chapters')::text AS regclass`,
    );
    this.tablesReady = Boolean(rows[0]?.regclass);
    return this.tablesReady;
  }

  async fetchCanonicalChaptersForQuickGenerate(
    classLevel: string,
    subject: string,
  ): Promise<KbCanonicalChapter[]> {
    if (!(await this.hasQuickCanonicalTables())) return [];

    const rows = await this.kbDb.query<{
      id: string;
      chapter_number: number;
      title: string;
      book_label: string | null;
      board: string;
      question_count: string;
    }>(
      `
      SELECT
        c.id,
        c.chapter_number,
        c.title,
        c.book_label,
        c.board,
        COUNT(q.id)::text AS question_count
      FROM quick_canonical_chapters c
      JOIN quick_chapter_source_mappings m ON m.canonical_chapter_id = c.id
      LEFT JOIN questions q
        ON q.document_id = m.document_id
       AND q.chapter_number = m.source_chapter_number
       AND ${ACTIVE_QUESTION_FILTER}
      WHERE ${this.classLevelMatchSql('c.class_level', '$1')}
        AND ${this.subjectMatchSql('c.subject', '$2')}
      GROUP BY c.id, c.chapter_number, c.title, c.book_label, c.board
      ORDER BY c.chapter_number
      `,
      [classLevel, subject],
    );

    return rows.map((row) => ({
      id: row.id,
      canonicalChapterId: row.id,
      chapterNumber: row.chapter_number,
      title: row.title,
      questionCount: Number(row.question_count) || 0,
      bookLabel: row.book_label ?? 'NCERT',
      board: row.board,
    }));
  }

  async expandCanonicalChapterSelections(
    canonicalChapterIds: string[],
  ): Promise<KbChapterSelection[]> {
    if (!(await this.hasQuickCanonicalTables())) return [];
    if (!canonicalChapterIds.length) return [];

    const rows = await this.kbDb.query<{
      canonical_chapter_id: string;
      document_id: string;
      source_chapter_number: number;
      sort_order: number;
      weight: string | number | null;
    }>(
      `
      SELECT
        m.canonical_chapter_id,
        m.document_id::text AS document_id,
        m.source_chapter_number,
        m.sort_order,
        m.weight
      FROM quick_chapter_source_mappings m
      WHERE m.canonical_chapter_id = ANY($1::text[])
      ORDER BY m.canonical_chapter_id, m.sort_order, m.weight DESC NULLS LAST, m.document_id, m.source_chapter_number
      `,
      [canonicalChapterIds],
    );

    return rows.map((row) => ({
      canonicalChapterId: row.canonical_chapter_id,
      documentId: row.document_id,
      chapterNumber: row.source_chapter_number,
      sortOrder: row.sort_order,
      weight: row.weight == null ? undefined : Number(row.weight),
    }));
  }

  private classLevelMatchSql(column: string, param: string): string {
    return `REGEXP_REPLACE(COALESCE(${column}, ''), '^class_0?', '') = REGEXP_REPLACE(${param}::text, '^0+', '')`;
  }

  private subjectMatchSql(column: string, param: string): string {
    return `(
      LOWER(${column}) = LOWER(${param})
      OR (LOWER(${param}) IN ('mathematics', 'maths', 'math') AND LOWER(${column}) IN ('mathematics', 'maths', 'math'))
      OR (LOWER(${param}) IN ('science') AND LOWER(${column}) IN ('science'))
      OR (LOWER(${param}) IN ('physics') AND LOWER(${column}) IN ('physics'))
    )`;
  }
}
