import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { KbDbProvider } from './kb-db.provider';
import type {
  KbBrowseRankRow,
  KbChapter,
  KbChapterQuestionStat,
  KbConceptBlueprint,
  KbLibraryBook,
  KbQuestionRow,
  KbSlotQuery,
} from './kb.types';

const ACTIVE_QUESTION_FILTER = `(q.status IS NULL OR q.status NOT IN ('rejected', 'deleted', 'archived'))`;

@Injectable()
export class KbQuestionRepository {
  constructor(private readonly kbDb: KbDbProvider) {}

  private questionColumnCache: Set<string> | null = null;

  assertEnabled() {
    if (!this.kbDb.isEnabled()) {
      throw new ServiceUnavailableException('KB database is not configured (KB_DATABASE_URL)');
    }
  }

  isEnabled(): boolean {
    return this.kbDb.isEnabled();
  }

  async fetchLibraryBooks(classLevel?: string, subject?: string): Promise<KbLibraryBook[]> {
    this.assertEnabled();
    const filters: string[] = [
      'q.document_id IS NOT NULL',
      'q.chapter_number IS NOT NULL',
      ACTIVE_QUESTION_FILTER,
    ];
    const params: unknown[] = [];
    if (classLevel) {
      params.push(classLevel);
      filters.push(this.classLevelMatchSql('q.class_level', `$${params.length}`));
    }
    if (subject) {
      params.push(subject);
      filters.push(this.subjectMatchSql('q.subject', `$${params.length}`));
    }

    const rows = await this.kbDb.query<{
      document_id: string;
      title: string;
      class_level: string;
      subject: string;
      chapter_count: string;
    }>(
      `
      SELECT
        q.document_id,
        COALESCE(NULLIF(MAX(q.book), ''), MAX(d.source_name), 'Untitled') AS title,
        MAX(q.class_level) AS class_level,
        MAX(q.subject) AS subject,
        COUNT(DISTINCT q.chapter_number)::text AS chapter_count
      FROM questions q
      JOIN documents d ON d.id = q.document_id
      WHERE ${filters.join(' AND ')}
      GROUP BY q.document_id
      ORDER BY COUNT(DISTINCT q.chapter_number) DESC, title
      `,
      params,
    );

    return rows.map((row) => ({
      documentId: row.document_id,
      title: row.title,
      classLevel: this.normalizeClassLevel(row.class_level),
      subject: this.normalizeSubject(row.subject),
      chapterCount: Number(row.chapter_count) || 0,
    }));
  }

  async fetchChapters(documentId: string): Promise<KbChapter[]> {
    this.assertEnabled();
    const rows = await this.kbDb.query<{
      document_id: string;
      chapter_number: number;
      title: string;
      book_label: string;
      question_count: string;
    }>(
      `
      SELECT
        q.document_id,
        q.chapter_number,
        COALESCE(NULLIF(MAX(q.chapter_name), ''), 'Chapter ' || q.chapter_number::text) AS title,
        COALESCE(NULLIF(MAX(q.book), ''), MAX(d.source_name), 'Untitled') AS book_label,
        COUNT(*)::text AS question_count
      FROM questions q
      JOIN documents d ON d.id = q.document_id
      WHERE q.document_id = $1
        AND q.chapter_number IS NOT NULL
        AND ${ACTIVE_QUESTION_FILTER}
      GROUP BY q.document_id, q.chapter_number
      ORDER BY q.chapter_number
      `,
      [documentId],
    );
    return rows.map((row) => this.mapChapterRow(row));
  }

  async fetchChaptersForClassSubject(classLevel: string, subject: string): Promise<KbChapter[]> {
    this.assertEnabled();
    const params: unknown[] = [classLevel, subject];
    const rows = await this.kbDb.query<{
      document_id: string;
      chapter_number: number;
      title: string;
      book_label: string;
      part_sort: number;
      question_count: string;
    }>(
      `
      SELECT
        q.document_id,
        q.chapter_number,
        COALESCE(NULLIF(MAX(q.chapter_name), ''), 'Chapter ' || q.chapter_number::text) AS title,
        COALESCE(NULLIF(MAX(q.book), ''), MAX(d.source_name), 'Untitled') AS book_label,
        CASE
          WHEN LOWER(COALESCE(MAX(q.book), MAX(d.source_name), '')) LIKE '%part ii%' THEN 2
          ELSE 1
        END AS part_sort,
        COUNT(*)::text AS question_count
      FROM questions q
      JOIN documents d ON d.id = q.document_id
      WHERE q.document_id IS NOT NULL
        AND q.chapter_number IS NOT NULL
        AND ${ACTIVE_QUESTION_FILTER}
        AND ${this.classLevelMatchSql('q.class_level', '$1')}
        AND ${this.subjectMatchSql('q.subject', '$2')}
        AND NOT (
          LOWER(COALESCE(q.book, d.source_name, '')) LIKE '%rd%sharma%'
        )
      GROUP BY q.document_id, q.chapter_number
      ORDER BY part_sort, q.chapter_number, book_label
      `,
      params,
    );
    return rows.map((row) => this.mapChapterRow(row));
  }

  async fetchChapterQuestionStats(
    documentId: string,
    chapterNumbers: number[],
    questionType?: string,
  ): Promise<KbChapterQuestionStat[]> {
    return this.fetchChapterQuestionStatsForSelections(
      chapterNumbers.map((chapterNumber) => ({ documentId, chapterNumber })),
      questionType,
    );
  }

  async fetchChapterQuestionStatsForSelections(
    selections: Array<{ documentId: string; chapterNumber: number }>,
    questionType?: string,
    excludeIds: string[] = [],
  ): Promise<KbChapterQuestionStat[]> {
    this.assertEnabled();
    if (!selections.length) return [];
    const conceptSql = await this.conceptSql();
    const documentIds = selections.map((item) => item.documentId);
    const chapterNumbers = selections.map((item) => item.chapterNumber);
    const params: unknown[] = [documentIds, chapterNumbers];
    let typeFilter = '';
    if (questionType) {
      params.push(questionType);
      typeFilter = `AND q.question_type = $${params.length}`;
    }
    let excludeFilter = '';
    if (excludeIds.length) {
      params.push(excludeIds);
      excludeFilter = `AND NOT (q.id::text = ANY($${params.length}::text[]))`;
    }
    const rows = await this.kbDb.query<{
      document_id: string;
      chapter_number: number;
      concept: string;
      question_type: string;
      count: string;
    }>(
      `
      SELECT
        q.document_id,
        q.chapter_number,
        ${conceptSql} AS concept,
        q.question_type,
        COUNT(*)::text AS count
      FROM questions q
      WHERE (q.document_id, q.chapter_number) IN (
        SELECT document_id::uuid, chapter_number
        FROM unnest($1::text[], $2::int[]) AS pairs(document_id, chapter_number)
      )
        AND ${ACTIVE_QUESTION_FILTER}
        ${typeFilter}
        ${excludeFilter}
      GROUP BY q.document_id, q.chapter_number, ${conceptSql}, q.question_type
      ORDER BY q.chapter_number, count DESC
      `,
      params,
    );
    return rows.map((row) => ({
      documentId: row.document_id,
      chapterNumber: row.chapter_number,
      concept: row.concept,
      questionType: row.question_type,
      count: Number(row.count) || 0,
    }));
  }

  async fetchConceptBlueprint(
    documentId: string,
    chapterNumber: number,
  ): Promise<KbConceptBlueprint[]> {
    this.assertEnabled();
    try {
      const rows = await this.kbDb.query<{ concept: string; weight: string }>(
        `
        SELECT concept, weight::text
        FROM chapter_concept_blueprints
        WHERE document_id = $1 AND chapter_number = $2
        ORDER BY weight DESC
        `,
        [documentId, chapterNumber],
      );
      return rows.map((row) => ({
        concept: row.concept,
        weight: Number(row.weight) || 1,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Active question IDs in the selected chapters for the given KB question type(s).
   * Used for per-class, per-chapter 80% anti-repeat pools.
   */
  async fetchQuestionIdsForSelections(
    selections: Array<{ documentId: string; chapterNumber: number }>,
    questionTypes: string[],
  ): Promise<string[]> {
    this.assertEnabled();
    if (!selections.length || !questionTypes.length) return [];
    const documentIds = selections.map((item) => item.documentId);
    const chapterNumbers = selections.map((item) => item.chapterNumber);
    const rows = await this.kbDb.query<{ id: string }>(
      `
      SELECT q.id::text AS id
      FROM questions q
      WHERE (q.document_id, q.chapter_number) IN (
        SELECT document_id::uuid, chapter_number
        FROM unnest($1::text[], $2::int[]) AS pairs(document_id, chapter_number)
      )
        AND LOWER(q.question_type) = ANY($3::text[])
        AND ${ACTIVE_QUESTION_FILTER}
      `,
      [documentIds, chapterNumbers, questionTypes.map((type) => type.toLowerCase())],
    );
    return rows.map((row) => row.id);
  }

  async fetchRecentUsageQuestionIds(teacherId: string, days = 30): Promise<string[]> {
    void teacherId;
    void days;
    return [];
  }

  async fetchQuestionOptionsById(questionId: string): Promise<unknown | null> {
    this.assertEnabled();
    const rows = await this.kbDb.query<{ options: unknown }>(
      `
      SELECT q.options
      FROM questions q
      WHERE q.id = $1::uuid
        AND ${ACTIVE_QUESTION_FILTER}
      LIMIT 1
      `,
      [questionId],
    );
    return rows[0]?.options ?? null;
  }

  async fetchCandidatesForSlot(query: KbSlotQuery): Promise<KbQuestionRow[]> {
    this.assertEnabled();
    const conceptSql = await this.conceptSql();
    const qualitySql = await this.qualityScoreSql();
    const bodySql = await this.bodySql();
    const questionColumns = await this.questionColumns();
    const params: unknown[] = [];
    const filters: string[] = [];
    const addParam = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (query.chapterSelections?.length) {
      const documentParam = addParam(query.chapterSelections.map((item) => item.documentId));
      const chapterParam = addParam(query.chapterSelections.map((item) => item.chapterNumber));
      filters.push(`(q.document_id, q.chapter_number) IN (
        SELECT document_id::uuid, chapter_number
        FROM unnest(${documentParam}::text[], ${chapterParam}::int[]) AS pairs(document_id, chapter_number)
      )`);
    } else if (query.documentId && query.chapterNumbers?.length) {
      filters.push(`q.document_id = ${addParam(query.documentId)}::uuid`);
      filters.push(`q.chapter_number = ANY(${addParam(query.chapterNumbers)}::int[])`);
    } else {
      throw new ServiceUnavailableException('KB slot query requires chapter selections');
    }

    filters.push(
      `LOWER(q.question_type) = ANY(${addParam(
        (query.questionTypes?.length ? query.questionTypes : [query.questionType]).map((type) =>
          type.toLowerCase(),
        ),
      )}::text[])`,
    );
    if (query.requiredDifficulties?.length) {
      const difficultyParam = addParam(query.requiredDifficulties.map((band) => band.toUpperCase()));
      if (query.allowNullDifficulty) {
        filters.push(
          `(q.difficulty IS NULL OR UPPER(q.difficulty) = ANY(${difficultyParam}::text[]))`,
        );
      } else {
        filters.push(`UPPER(q.difficulty) = ANY(${difficultyParam}::text[])`);
      }
    }
    filters.push(`NOT (q.id::text = ANY(${addParam(query.excludeIds)}::text[]))`);
    filters.push(ACTIVE_QUESTION_FILTER);

    if (query.concept) {
      filters.push(`${conceptSql} = ${addParam(query.concept)}`);
    }
    if (query.marksMin !== undefined) {
      filters.push(`(q.marks IS NULL OR q.marks >= ${addParam(query.marksMin)})`);
    }
    if (query.marksMax !== undefined) {
      filters.push(`(q.marks IS NULL OR q.marks <= ${addParam(query.marksMax)})`);
    }
    if (query.maxTimeSec !== undefined) {
      filters.push(`(q.expected_time_sec IS NULL OR q.expected_time_sec <= ${addParam(query.maxTimeSec)})`);
    }
    if (query.minTimeSec !== undefined) {
      filters.push(`(q.expected_time_sec IS NULL OR q.expected_time_sec >= ${addParam(query.minTimeSec)})`);
    }
    const effectiveTypes = (query.questionTypes?.length ? query.questionTypes : [query.questionType]).map(
      (type) => type.toLowerCase(),
    );
    if (effectiveTypes.includes('mcq')) {
      filters.push(`(q.options IS NOT NULL AND q.options::text NOT IN ('null', '[]', '{}'))`);
    }

    const limitParam = addParam(query.limit ?? 40);

    const rows = await this.kbDb.query<Record<string, unknown>>(
      `
      SELECT
        q.id::text AS id,
        q.document_id,
        q.chapter_number,
        q.question_type,
        q.difficulty,
        q.bloom_level,
        ${conceptSql} AS primary_concept,
        ${questionColumns.has('reasoning_graph') ? 'q.reasoning_graph' : 'NULL::text'} AS reasoning_graph,
        ${questionColumns.has('duplicate_cluster') ? 'q.duplicate_cluster' : 'NULL::integer'} AS duplicate_cluster,
        ${qualitySql} AS quality_score,
        q.marks::float8 AS marks,
        q.expected_time_sec,
        ${bodySql} AS body,
        q.answer,
        q.options,
        q.sub_questions,
        ${questionColumns.has('case_passage') ? 'q.case_passage' : 'NULL::text AS case_passage'},
        q.concepts,
        q.confidence::float8 AS confidence,
        ${this.figureSelectSql(questionColumns)}
      FROM questions q
      WHERE ${filters.join(' AND ')}
      ORDER BY ${qualitySql} DESC NULLS LAST, q.confidence DESC NULLS LAST, RANDOM()
      LIMIT ${limitParam}
      `,
      params,
    );

    return rows.map((row) => this.mapQuestionRow(row));
  }

  async filterWorksheetSimpleSelections(
    selections: Array<{ documentId: string; chapterNumber: number; canonicalChapterId?: string; sortOrder?: number }>,
  ): Promise<Array<{ documentId: string; chapterNumber: number; canonicalChapterId?: string; sortOrder?: number }>> {
    this.assertEnabled();
    if (!selections.length) return [];
    const documentIds = [...new Set(selections.map((item) => item.documentId))];
    const rows = await this.kbDb.query<{ id: string }>(
      `
      SELECT d.id::text AS id
      FROM documents d
      WHERE d.id = ANY($1::uuid[])
        AND LOWER(COALESCE(d.source_metadata->>'ingest_mode', '')) = 'worksheet_simple'
      `,
      [documentIds],
    );
    const allowed = new Set(rows.map((row) => row.id));
    return selections.filter((selection) => allowed.has(selection.documentId));
  }

  async fetchDumpQuestionsForSelections(
    selections: Array<{ documentId: string; chapterNumber: number }>,
  ): Promise<KbQuestionRow[]> {
    this.assertEnabled();
    if (!selections.length) return [];
    const conceptSql = await this.conceptSql();
    const qualitySql = await this.qualityScoreSql();
    const bodySql = await this.bodySql();
    const questionColumns = await this.questionColumns();
    const documentIds = selections.map((item) => item.documentId);
    const chapterNumbers = selections.map((item) => item.chapterNumber);
    const rows = await this.kbDb.query<Record<string, unknown>>(
      `
      SELECT
        q.id::text AS id,
        q.document_id,
        q.chapter_number,
        q.question_type,
        q.difficulty,
        q.bloom_level,
        ${conceptSql} AS primary_concept,
        ${questionColumns.has('reasoning_graph') ? 'q.reasoning_graph' : 'NULL::text'} AS reasoning_graph,
        ${questionColumns.has('duplicate_cluster') ? 'q.duplicate_cluster' : 'NULL::integer'} AS duplicate_cluster,
        ${qualitySql} AS quality_score,
        q.marks::float8 AS marks,
        q.expected_time_sec,
        ${bodySql} AS body,
        q.answer,
        q.options,
        q.sub_questions,
        ${questionColumns.has('case_passage') ? 'q.case_passage' : 'NULL::text AS case_passage'},
        q.concepts,
        q.confidence::float8 AS confidence,
        ${this.figureSelectSql(questionColumns)}
      FROM questions q
      JOIN documents d ON d.id = q.document_id
      WHERE (q.document_id, q.chapter_number) IN (
        SELECT document_id::uuid, chapter_number
        FROM unnest($1::text[], $2::int[]) AS pairs(document_id, chapter_number)
      )
        AND LOWER(COALESCE(d.source_metadata->>'ingest_mode', '')) = 'worksheet_simple'
        AND ${ACTIVE_QUESTION_FILTER}
      ORDER BY q.created_at ASC NULLS LAST, q.id ASC
      `,
      [documentIds, chapterNumbers],
    );
    return rows.map((row) => this.mapQuestionRow(row));
  }

  async fetchBrowseRankRows(
    selections: Array<{ documentId: string; chapterNumber: number }>,
  ): Promise<KbBrowseRankRow[]> {
    this.assertEnabled();
    if (!selections.length) return [];
    const conceptSql = await this.conceptSql();
    const qualitySql = await this.qualityScoreSql();
    const documentIds = selections.map((item) => item.documentId);
    const chapterNumbers = selections.map((item) => item.chapterNumber);
    const rows = await this.kbDb.query<{
      id: string;
      document_id: string;
      chapter_number: number;
      question_type: string;
      difficulty: string | null;
      bloom_level: string | null;
      primary_concept: string | null;
      quality_score: number | null;
      confidence: number | null;
      options: unknown;
    }>(
      `
      SELECT
        q.id::text AS id,
        q.document_id,
        q.chapter_number,
        q.question_type,
        q.difficulty,
        q.bloom_level,
        ${conceptSql} AS primary_concept,
        ${qualitySql} AS quality_score,
        q.confidence::float8 AS confidence,
        q.options
      FROM questions q
      WHERE (q.document_id, q.chapter_number) IN (
        SELECT document_id::uuid, chapter_number
        FROM unnest($1::text[], $2::int[]) AS pairs(document_id, chapter_number)
      )
        AND ${ACTIVE_QUESTION_FILTER}
      `,
      [documentIds, chapterNumbers],
    );
    return rows.map((row) => ({
      id: String(row.id),
      documentId: String(row.document_id),
      chapterNumber: Number(row.chapter_number),
      questionType: String(row.question_type),
      difficulty: row.difficulty ? String(row.difficulty) : null,
      bloomLevel: row.bloom_level ? String(row.bloom_level) : null,
      primaryConcept: row.primary_concept ? String(row.primary_concept) : null,
      qualityScore: row.quality_score != null ? Number(row.quality_score) : null,
      confidence: row.confidence != null ? Number(row.confidence) : null,
      options: row.options,
    }));
  }

  async fetchQuestionsByIds(ids: string[]): Promise<KbQuestionRow[]> {
    this.assertEnabled();
    const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    if (!uniqueIds.length) return [];
    const conceptSql = await this.conceptSql();
    const qualitySql = await this.qualityScoreSql();
    const bodySql = await this.bodySql();
    const questionColumns = await this.questionColumns();
    const rows = await this.kbDb.query<Record<string, unknown>>(
      `
      SELECT
        q.id::text AS id,
        q.document_id,
        q.chapter_number,
        q.question_type,
        q.difficulty,
        q.bloom_level,
        ${conceptSql} AS primary_concept,
        ${questionColumns.has('reasoning_graph') ? 'q.reasoning_graph' : 'NULL::text'} AS reasoning_graph,
        ${questionColumns.has('duplicate_cluster') ? 'q.duplicate_cluster' : 'NULL::integer'} AS duplicate_cluster,
        ${qualitySql} AS quality_score,
        q.marks::float8 AS marks,
        q.expected_time_sec,
        ${bodySql} AS body,
        q.answer,
        q.options,
        q.sub_questions,
        ${questionColumns.has('case_passage') ? 'q.case_passage' : 'NULL::text AS case_passage'},
        q.concepts,
        q.confidence::float8 AS confidence,
        ${this.figureSelectSql(questionColumns)}
      FROM questions q
      JOIN unnest($1::uuid[]) WITH ORDINALITY AS ids(id, ord) ON q.id = ids.id
      WHERE ${ACTIVE_QUESTION_FILTER}
      ORDER BY ids.ord
      `,
      [uniqueIds],
    );
    return rows.map((row) => this.mapQuestionRow(row));
  }

  private mapChapterRow(row: {
    document_id: string;
    chapter_number: number;
    title: string;
    book_label: string;
    question_count: string;
    part_sort?: number;
  }): KbChapter {
    const bookLabel = row.book_label;
    const partLabel = /part ii/i.test(bookLabel) ? 'Part II' : 'Part I';
    return {
      id: `${row.document_id}:${row.chapter_number}`,
      documentId: row.document_id,
      chapterNumber: row.chapter_number,
      title: row.title,
      questionCount: Number(row.question_count) || 0,
      bookLabel,
      partLabel,
    };
  }

  private normalizeClassLevel(value: string | null | undefined): string {
    if (!value) return '';
    const match = value.match(/(\d{1,2})/);
    return match ? String(Number(match[1])) : value;
  }

  private normalizeSubject(value: string | null | undefined): string {
    if (!value) return '';
    const lower = value.toLowerCase();
    if (lower === 'mathematics' || lower === 'maths' || lower === 'math') return 'Mathematics';
    if (lower === 'science') return 'Science';
    if (lower === 'physics') return 'Physics';
    return value.charAt(0).toUpperCase() + value.slice(1);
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

  private async questionColumns(): Promise<Set<string>> {
    if (!this.questionColumnCache) {
      const rows = await this.kbDb.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'questions'`,
      );
      this.questionColumnCache = new Set(rows.map((row) => row.column_name));
    }
    return this.questionColumnCache;
  }

  private async conceptSql(): Promise<string> {
    const columns = await this.questionColumns();
    if (columns.has('primary_concept')) {
      return "COALESCE(q.primary_concept, q.concepts->>0, 'general')";
    }
    return "COALESCE(q.concepts->>0, 'general')";
  }

  private async qualityScoreSql(): Promise<string> {
    const columns = await this.questionColumns();
    if (columns.has('quality_score') && columns.has('efficacy_score')) {
      return 'COALESCE(q.quality_score, q.efficacy_score)::float8';
    }
    if (columns.has('quality_score')) return 'q.quality_score::float8';
    if (columns.has('efficacy_score')) return 'q.efficacy_score::float8';
    return 'NULL::float8';
  }

  private figureSelectSql(columns: Set<string>): string {
    return [
      columns.has('image_url') ? 'q.image_url' : 'NULL::text AS image_url',
      columns.has('image_required') ? 'q.image_required' : 'NULL::boolean AS image_required',
      columns.has('diagrams') ? 'q.diagrams' : 'NULL::jsonb AS diagrams',
      columns.has('diagram_description') ? 'q.diagram_description' : 'NULL::text AS diagram_description',
    ].join(',\n        ');
  }

  private async bodySql(): Promise<string> {
    const columns = await this.questionColumns();
    const parts: string[] = [];
    if (columns.has('body')) parts.push('q.body');
    if (columns.has('prompt')) parts.push('q.prompt');
    if (columns.has('question_text')) parts.push('q.question_text');
    if (!parts.length) return "''";
    return `COALESCE(${parts.join(', ')}, '')`;
  }

  private mapQuestionRow(row: Record<string, unknown>): KbQuestionRow {
    return {
      id: String(row.id),
      documentId: String(row.document_id),
      chapterNumber: Number(row.chapter_number),
      questionType: String(row.question_type),
      difficulty: row.difficulty ? String(row.difficulty) : null,
      bloomLevel: row.bloom_level ? String(row.bloom_level) : null,
      primaryConcept: row.primary_concept ? String(row.primary_concept) : null,
      reasoningGraph: row.reasoning_graph ? String(row.reasoning_graph) : null,
      duplicateCluster: row.duplicate_cluster != null ? Number(row.duplicate_cluster) : null,
      qualityScore: row.quality_score != null ? Number(row.quality_score) : null,
      marks: row.marks != null ? Number(row.marks) : null,
      expectedTimeSec: row.expected_time_sec != null ? Number(row.expected_time_sec) : null,
      body: String(row.body ?? ''),
      answer: row.answer ? String(row.answer) : null,
      options: row.options,
      subQuestions: row.sub_questions,
      concepts: this.parseConcepts(row.concepts),
      confidence: row.confidence != null ? Number(row.confidence) : null,
      imageUrl: row.image_url ? String(row.image_url) : null,
      imageRequired: row.image_required == null ? null : Boolean(row.image_required),
      diagrams: row.diagrams ?? null,
      diagramDescription: row.diagram_description ? String(row.diagram_description) : null,
      casePassage: row.case_passage ? String(row.case_passage) : null,
    };
  }

  private parseConcepts(value: unknown): string[] {
    if (!value) return [];
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch {
        return [value];
      }
    }
    return [];
  }
}
