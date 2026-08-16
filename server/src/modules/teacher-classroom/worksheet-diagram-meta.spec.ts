import {
  applyAttachQuestionDiagram,
  applyRemoveQuestionDiagram,
  applyUploadQuestionDiagram,
  uniqueWorksheetDiagrams,
} from './worksheet-diagram-meta';

describe('uniqueWorksheetDiagrams', () => {
  it('keeps one diagram when three subparts share an assetId', () => {
    const unique = uniqueWorksheetDiagrams([
      { label: 'Fig. 1', assetId: 'FIG_3', diagramImageUrl: 'https://cdn/fig3.png' },
      { label: 'Fig. 1', assetId: 'FIG_3', diagramImageUrl: 'https://cdn/fig3.png' },
      { label: 'Fig. 1', assetId: 'FIG_3', diagramImageUrl: 'https://cdn/fig3.png' },
    ]);
    expect(unique).toHaveLength(1);
    expect(unique[0].assetId).toBe('FIG_3');
  });

  it('dedupes by image URL when assetId is missing', () => {
    const unique = uniqueWorksheetDiagrams([
      { diagramImageUrl: 'https://cdn/same.png' },
      { diagramImageUrl: 'https://cdn/same.png' },
      { diagramImageUrl: 'https://cdn/other.png' },
    ]);
    expect(unique.map((item) => item.diagramImageUrl)).toEqual([
      'https://cdn/same.png',
      'https://cdn/other.png',
    ]);
  });
});

describe('applyRemoveQuestionDiagram', () => {
  it('splices the only slot and clears URLs', () => {
    const result = applyRemoveQuestionDiagram(
      [
        {
          label: 'Fig. 1',
          diagramImageUrl: 'https://cdn/fig.png',
          assetId: 'FIG_1',
        },
      ],
      { partIndex: 0 },
    );
    expect(result.diagrams).toEqual([]);
    expect(result.diagramImageUrls).toEqual([]);
  });
});

describe('applyAttachQuestionDiagram', () => {
  it('is a no-op when that assetId is already bound', () => {
    const diagrams = [
      { label: 'Fig. 1', assetId: 'FIG_3', diagramImageUrl: 'https://cdn/fig3.png' },
    ];
    const result = applyAttachQuestionDiagram(diagrams, ['https://cdn/fig3.png'], {
      assetId: 'FIG_3',
      imageUrl: 'https://cdn/fig3.png',
    });
    expect(result.attached).toBe(false);
    expect(result.diagrams).toHaveLength(1);
    expect(result.diagrams).toBe(diagrams);
  });
});

describe('applyUploadQuestionDiagram', () => {
  it('pushes a new slot when partIndex is omitted and slots already exist', () => {
    const result = applyUploadQuestionDiagram(
      [{ label: 'Fig. 1', diagramImageUrl: 'https://cdn/old.png' }],
      'https://cdn/new.png',
    );
    expect(result.diagrams).toHaveLength(2);
    expect(result.diagramImageUrls).toEqual(['https://cdn/old.png', 'https://cdn/new.png']);
  });
});
