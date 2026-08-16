import type {
  WorksheetDocument,
  WorksheetQuestionItem,
  WorksheetQuestionMeta,
  WorksheetQuestionSnapshot,
} from './worksheet-document';

export function metaFromQuestionPayload(
  meta: Record<string, unknown> | null | undefined,
): Partial<WorksheetQuestionMeta> {
  const source = meta ?? {};
  const diagrams = Array.isArray(source.diagrams)
    ? source.diagrams
        .map((raw) => {
          const diagram = (raw ?? {}) as Record<string, unknown>;
          const diagramText =
            typeof diagram.diagramText === 'string' ? diagram.diagramText.trim() : '';
          const diagramSvg =
            typeof diagram.diagramSvg === 'string' && diagram.diagramSvg.trim()
              ? diagram.diagramSvg
              : null;
          const diagramImageUrl =
            typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()
              ? diagram.diagramImageUrl.trim()
              : null;
          if (!diagramText && !diagramSvg && !diagramImageUrl) return null;
          const status = diagram.diagramVerifyStatus;
          const diagramVerifyStatus: 'matched' | 'failed' | 'skipped' =
            status === 'matched' || status === 'failed' || status === 'skipped'
              ? status
              : 'skipped';
          return {
            label:
              typeof diagram.label === 'string' && diagram.label.trim()
                ? diagram.label.trim()
                : null,
            diagramText: diagramText || undefined,
            diagramSvg,
            diagramImageUrl,
            diagramVerifyStatus,
            assetId:
              typeof diagram.assetId === 'string' && diagram.assetId.trim()
                ? diagram.assetId.trim()
                : null,
            lowConfidence: Boolean(diagram.lowConfidence),
          };
        })
        .filter((diagram): diagram is NonNullable<typeof diagram> => diagram != null)
    : undefined;

  return {
    needsDiagram: Boolean(source.needsDiagram),
    diagramImageUrls: Array.isArray(source.diagramImageUrls)
      ? source.diagramImageUrls.map(String).map((url) => url.trim()).filter(Boolean)
      : [],
    diagrams: Array.isArray(source.diagrams) ? diagrams ?? [] : diagrams,
  };
}

export function applySavedDiagramMetaToItem(
  item: WorksheetQuestionItem,
  meta: Partial<WorksheetQuestionMeta>,
): WorksheetQuestionItem {
  const patchSnapshot = (snapshot: WorksheetQuestionSnapshot): WorksheetQuestionSnapshot => ({
    ...snapshot,
    meta: {
      ...snapshot.meta,
      ...meta,
    },
  });
  return {
    ...item,
    originalContent: patchSnapshot(item.originalContent),
    editedContent: item.editedContent ? patchSnapshot(item.editedContent) : undefined,
  };
}

export function applySavedDiagramMetaToDocument(
  doc: WorksheetDocument,
  questionId: string,
  meta: Partial<WorksheetQuestionMeta>,
): WorksheetDocument {
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      questions: section.questions.map((item) =>
        item.id === questionId ? applySavedDiagramMetaToItem(item, meta) : item,
      ),
    })),
  };
}
