import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import type { WorksheetDraft, WorksheetQuestion } from '@prisma/client';
import { parseWorksheetQuestionOptions } from './worksheet-question-options';

type SectionMeta = {
  id: string;
  label: string;
  questionType: string;
  marksPerQuestion: number;
  sectionPoints: number;
};

const IMAGE_FETCH_MS = 8000;
const IMAGE_MAX_WIDTH = 480;
const IMAGE_MAX_HEIGHT = 220;

@Injectable()
export class WorksheetPdfService {
  async buildWorksheetPdf(
    worksheet: WorksheetDraft & { questions: WorksheetQuestion[] },
    options: { includeAnswerKey?: boolean } = {},
  ): Promise<Buffer> {
    const metadata = (worksheet.metadata ?? {}) as Record<string, unknown>;
    const sections = Array.isArray(metadata.sections)
      ? (metadata.sections as SectionMeta[])
      : [];
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));

    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    doc.fontSize(18).text(worksheet.title, { align: 'center' });
    doc.moveDown(0.5);
    doc
      .fontSize(11)
      .fillColor('#444')
      .text(
        [
          worksheet.gradeLevel?.replace('CLASS_', 'Class '),
          worksheet.subject,
          worksheet.bookLabel,
          worksheet.chapterLabel,
        ]
          .filter(Boolean)
          .join(' · '),
        { align: 'center' },
      );
    doc.moveDown(1);
    doc.fillColor('#000');

    const renderQuestion = async (
      question: WorksheetQuestion,
      index: number,
      sectionType?: string,
    ) => {
      const meta = (question.metadata ?? {}) as Record<string, unknown>;
      const questionType = String(meta.questionType ?? sectionType ?? question.kind ?? '');
      const mcqOptions = parseWorksheetQuestionOptions(
        question.options,
        question.prompt,
        questionType,
        question.kind,
      );

      doc.text(`${index + 1}. ${question.prompt}`, { width: 500 });
      await this.embedDiagramImages(doc, meta);
      if (mcqOptions?.length) {
        doc.moveDown(0.2);
        mcqOptions.forEach((option) => {
          doc.fontSize(10).text(`   ${option.key}) ${option.text}`, { width: 480 });
        });
        doc.fontSize(11);
      }
      if (question.marks != null) {
        doc.fontSize(9).fillColor('#666').text(`[${question.marks} mark${question.marks === 1 ? '' : 's'}]`, { align: 'right' });
        doc.fillColor('#000').fontSize(11);
      }
      doc.moveDown(0.4);
    };

    if (sections.length) {
      for (const section of sections) {
        const sectionQuestions = worksheet.questions.filter((question) => {
          const meta = (question.metadata ?? {}) as Record<string, unknown>;
          return meta.sectionId === section.id;
        });
        doc.fontSize(13).text(section.label, { underline: true });
        doc
          .fontSize(10)
          .fillColor('#555')
          .text(
            `${sectionQuestions.length} × ${section.marksPerQuestion} = ${section.sectionPoints} marks`,
          );
        doc.moveDown(0.5);
        doc.fillColor('#000').fontSize(11);
        for (const [index, question] of sectionQuestions.entries()) {
          await renderQuestion(question, index, section.questionType);
        }
        doc.moveDown(0.8);
      }
    } else {
      for (const [index, question] of worksheet.questions.entries()) {
        await renderQuestion(question, index);
      }
    }

    if (options.includeAnswerKey) {
      doc.addPage();
      doc.fontSize(16).text('Answer Key', { underline: true });
      doc.moveDown(0.8);
      worksheet.questions.forEach((question, index) => {
        doc.fontSize(11).text(`${index + 1}. ${question.answer ?? '—'}`);
        doc.moveDown(0.3);
      });
    }

    doc.end();
    return done;
  }

  private async embedDiagramImages(
    doc: PDFKit.PDFDocument,
    meta: Record<string, unknown>,
  ): Promise<void> {
    for (const url of collectDiagramImageUrls(meta)) {
      const image = await fetchPdfImage(url);
      if (!image) continue;
      try {
        doc.moveDown(0.2);
        doc.image(image, { fit: [IMAGE_MAX_WIDTH, IMAGE_MAX_HEIGHT] });
        doc.moveDown(0.3);
      } catch {
        // Skip blobs PDFKit cannot decode (e.g. webp).
      }
    }
  }
}

export function collectDiagramImageUrls(meta: Record<string, unknown>): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== 'string') return;
    const url = value.trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };
  if (Array.isArray(meta.diagramImageUrls)) {
    meta.diagramImageUrls.forEach(add);
  }
  if (Array.isArray(meta.diagrams)) {
    for (const raw of meta.diagrams) {
      const diagram = (raw ?? {}) as Record<string, unknown>;
      add(diagram.diagramImageUrl);
    }
  }
  return urls;
}

async function fetchPdfImage(url: string): Promise<Buffer | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(IMAGE_FETCH_MS) });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}
