import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applySavedDiagramMetaToDocument,
  applySavedDiagramMetaToItem,
  metaFromQuestionPayload,
} from './diagram-slots.ts';
import { displayQuestionContent, type WorksheetQuestionItem } from './worksheet-document.ts';

function itemWithPhoto(id = 'q1'): WorksheetQuestionItem {
  const snapshot = {
    id,
    source: 'generated' as const,
    body: 'Look at the figure.',
    questionType: 'case_study' as const,
    meta: {
      diagrams: [{ label: 'Fig. 1', diagramImageUrl: 'https://cdn/fig.png', assetId: 'FIG_1' }],
      diagramImageUrls: ['https://cdn/fig.png'],
    },
  };
  return {
    id,
    source: 'generated',
    originalContent: snapshot,
    marks: 4,
    order: 0,
  };
}

describe('metaFromQuestionPayload', () => {
  it('maps an empty spliced diagrams array', () => {
    const meta = metaFromQuestionPayload({
      diagrams: [],
      diagramImageUrls: [],
    });
    assert.deepEqual(meta.diagrams, []);
    assert.deepEqual(meta.diagramImageUrls, []);
  });
});

describe('applySavedDiagramMetaToItem', () => {
  it('writes server metadata into originalContent so Cancel cannot restore the photo', () => {
    const removed = metaFromQuestionPayload({ diagrams: [], diagramImageUrls: [] });
    const saved = applySavedDiagramMetaToItem(itemWithPhoto(), removed);
    const afterCancel = saved; // setDraft(doc) after both were patched
    assert.deepEqual(afterCancel.originalContent.meta.diagrams, []);
    assert.deepEqual(afterCancel.originalContent.meta.diagramImageUrls, []);
    assert.equal(displayQuestionContent(afterCancel).meta.diagrams?.length ?? 0, 0);
  });

  it('updates editedContent too so display does not keep the old URL', () => {
    const base = itemWithPhoto();
    const withEdits: WorksheetQuestionItem = {
      ...base,
      editedContent: {
        ...base.originalContent,
        body: 'Edited stem',
        meta: { ...base.originalContent.meta },
      },
    };
    const removed = metaFromQuestionPayload({ diagrams: [], diagramImageUrls: [] });
    const saved = applySavedDiagramMetaToItem(withEdits, removed);
    assert.equal(saved.editedContent?.body, 'Edited stem');
    assert.deepEqual(saved.editedContent?.meta.diagrams, []);
    assert.equal(displayQuestionContent(saved).meta.diagrams?.length ?? 0, 0);
  });
});

describe('applySavedDiagramMetaToDocument', () => {
  it('Cancel / switch-edit after Remove does not restore the photo', () => {
    const question = itemWithPhoto();
    const doc = {
      id: 'ws-1',
      title: 'Paper',
      createdAt: '',
      sections: [
        {
          id: 's1',
          label: 'Section C',
          marksPerQuestion: 4,
          questions: [question],
        },
      ],
    };
    const removed = metaFromQuestionPayload({ diagrams: [], diagramImageUrls: [] });
    const nextDoc = applySavedDiagramMetaToDocument(doc, question.id, removed);
    const nextDraft = applySavedDiagramMetaToDocument(doc, question.id, removed);
    const afterCancel = nextDoc;
    assert.equal(
      displayQuestionContent(afterCancel.sections[0]!.questions[0]!).meta.diagrams?.length ?? 0,
      0,
    );
    assert.equal(
      displayQuestionContent(nextDraft.sections[0]!.questions[0]!).meta.diagrams?.length ?? 0,
      0,
    );
  });
});
