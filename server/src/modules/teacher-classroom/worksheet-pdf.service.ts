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

    const renderQuestion = (question: WorksheetQuestion, index: number, sectionType?: string) => {
      const meta = (question.metadata ?? {}) as Record<string, unknown>;
      const questionType = String(meta.questionType ?? sectionType ?? question.kind ?? '');
      const mcqOptions = parseWorksheetQuestionOptions(
        question.options,
        question.prompt,
        questionType,
        question.kind,
      );

      doc.text(`${index + 1}. ${question.prompt}`, { width: 500 });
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
        sectionQuestions.forEach((question, index) => {
          renderQuestion(question, index, section.questionType);
        });
        doc.moveDown(0.8);
      }
    } else {
      worksheet.questions.forEach((question, index) => {
        renderQuestion(question, index);
      });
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
}
