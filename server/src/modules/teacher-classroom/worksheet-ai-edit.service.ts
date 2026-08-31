import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AiService } from '../../infrastructure/ai/ai.service';
import { LlmProvider } from '../../infrastructure/ai/providers/llm.provider';
import { correctorSubject } from '../../common/subject';

export type WorksheetAiEditQuestion = {
  id: string;
  body: string;
  questionType: string;
  options?: Array<{ key: string; text: string }>;
  correctOption?: string;
  answer?: string;
  solutionSteps?: string[];
  marks?: number;
};

export type WorksheetAiEditResult = {
  suggested: WorksheetAiEditQuestion;
  rationale?: string;
};

export const CORRECT_PRINT_TOKEN = 'correct-print';

export const CORRECT_PRINT_RUBRIC = `Fix this worksheet question for print and KaTeX rendering.
- Repair LaTeX so math renders; wrap math in \\(...\\) or $...$.
- If the stem contains a data table, pictograph, tally chart, or flattened grid, rewrite that part as a GitHub-flavored markdown table with a separator row.
- Escape | inside cells as \\|.
- Pictograph / icon charts: two columns (category | symbols); draw each printed icon as ●.
- Keep blanks as ______; do not invent numbers, rows, or sub-parts.
- Do not change meaning, marks, or difficulty.`;

export function isCorrectPrintInstruction(instruction?: string): boolean {
  const trimmed = instruction?.trim() ?? '';
  return (
    /^correct-print$/i.test(trimmed) ||
    /Fix this worksheet question for print/i.test(trimmed)
  );
}

export function resolveAiEditInstruction(instruction?: string): string {
  const trimmed = instruction?.trim() ?? '';
  if (isCorrectPrintInstruction(trimmed)) return CORRECT_PRINT_RUBRIC;
  return trimmed || 'Improve clarity; keep same difficulty and type.';
}

@Injectable()
export class WorksheetAiEditService {
  private readonly logger = new Logger(WorksheetAiEditService.name);

  constructor(
    private readonly ai: AiService,
    private readonly llm: LlmProvider,
  ) {}

  async suggestEdit(opts: {
    current: WorksheetAiEditQuestion;
    instruction?: string;
    worksheetTitle?: string;
    userId: string;
    subject?: string | null;
  }): Promise<WorksheetAiEditResult> {
    const { current, instruction, worksheetTitle, userId, subject } = opts;

    if (!this.llm.isReady()) {
      throw new ServiceUnavailableException(this.llm.configurationMessage());
    }

    const isCorrectPrint = isCorrectPrintInstruction(instruction);
    const teacherInstruction = resolveAiEditInstruction(instruction);
    const pack = correctorSubject(subject);
    const subjectLine =
      pack === 'physics'
        ? 'You edit a single NCERT/CBSE physics worksheet question. Keep SI units, vector arrows, and printed data tables. Do not rewrite the question as mathematics.'
        : 'You edit a single NCERT/CBSE mathematics worksheet question.';

    try {
      const response = await this.ai.generateText(
        {
          system: `${subjectLine}
Return ONLY valid JSON matching this shape:
{
  "body": "string with LaTeX inline math using $...$ or \\(...\\)",
  "options": [{"key":"A","text":"..."},{"key":"B","text":"..."}] or null,
  "correctOption": "A" or null,
  "answer": "string",
  "solutionSteps": ["step1"],
  "rationale": "one sentence why you changed it"
}
Rules:
- Apply the teacher instruction literally. If they ask to change option A, return the full updated options array.
- Keep questionType "${current.questionType}" and marks ${current.marks ?? 'unchanged'} unless the teacher asks otherwise.
- Do not return unchanged content when the teacher requested a specific edit.
- For MCQ, always return all options (A, B, C, D) when any option changes.
- When repairing tables, emit GitHub-flavored markdown tables in body (separator row required). Escape | inside cells as \\|. Pictograph icons as ●.`,
          prompt: JSON.stringify({
            worksheetTitle,
            instruction: teacherInstruction,
            current: {
              body: current.body,
              questionType: current.questionType,
              options: current.options,
              correctOption: current.correctOption,
              answer: current.answer,
              marks: current.marks,
            },
          }),
          temperature: 0.4,
          maxTokens: isCorrectPrint ? 6000 : 4000,
          jsonObject: true,
        },
        { userId, allowStale: false },
      );

      const parsed = this.parseJsonResponse(response.text);
      if (!parsed.body?.trim()) {
        throw new Error('AI returned empty body');
      }

      const nextOptions = parsed.options ?? current.options;
      const suggested: WorksheetAiEditQuestion = {
        ...current,
        body: parsed.body.trim(),
        options: nextOptions,
        correctOption: parsed.correctOption ?? current.correctOption,
        answer: parsed.answer ?? current.answer,
        solutionSteps: parsed.solutionSteps ?? current.solutionSteps,
      };

      if (!this.hasMeaningfulChange(current, suggested, teacherInstruction)) {
        throw new Error('AI returned an unchanged question. Try a more specific instruction.');
      }

      return {
        suggested,
        rationale: parsed.rationale,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI edit failed';
      this.logger.warn(`AI edit failed: ${message}`);
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException(
        message.includes('LLM_PROVIDER_NOT_CONFIGURED') || message.includes('AZURE_OPENAI_NOT_CONFIGURED')
          ? this.llm.configurationMessage()
          : `AI edit failed: ${message}`,
      );
    }
  }

  private parseJsonResponse(raw: string): {
    body?: string;
    options?: Array<{ key: string; text: string }>;
    correctOption?: string;
    answer?: string;
    solutionSteps?: string[];
    rationale?: string;
  } {
    const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    if (!cleaned) throw new Error('AI returned an empty response');
    try {
      return JSON.parse(cleaned);
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('AI returned invalid JSON');
      return JSON.parse(match[0]);
    }
  }

  private hasMeaningfulChange(
    current: WorksheetAiEditQuestion,
    suggested: WorksheetAiEditQuestion,
    instruction: string,
  ): boolean {
    if (current.body.trim() !== suggested.body.trim()) return true;
    if ((current.answer ?? '') !== (suggested.answer ?? '')) return true;
    if ((current.correctOption ?? '') !== (suggested.correctOption ?? '')) return true;
    if (JSON.stringify(current.options ?? []) !== JSON.stringify(suggested.options ?? [])) return true;
    if (JSON.stringify(current.solutionSteps ?? []) !== JSON.stringify(suggested.solutionSteps ?? [])) {
      return true;
    }
    return !instruction;
  }
}
