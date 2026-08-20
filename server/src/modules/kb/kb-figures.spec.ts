import { kbFiguresToWorksheetMeta } from './kb-figures';

const KB_URL =
  'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q/d1.png';
const KB_URL_2 =
  'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q/d2.png';

describe('kbFiguresToWorksheetMeta', () => {
  it('maps image_url and diagrams[].storage_uri onto diagramImageUrls without duplicates', () => {
    const meta = kbFiguresToWorksheetMeta({
      imageUrl: KB_URL,
      imageRequired: true,
      diagramDescription: 'Circle with centre O',
      diagrams: [
        {
          diagram_id: 'd1',
          storage_uri: KB_URL,
          description: 'Circle crop',
          source: 'worksheet_simple_crop',
        },
      ],
    });
    expect(meta.diagramImageUrls).toEqual([KB_URL]);
    expect(meta.needsDiagram).toBe(true);
    expect(meta.diagramText).toBe('Circle crop');
    expect(meta.diagramTextStatus).toBe('ready');
    expect(meta.diagrams).toEqual([
      {
        label: null,
        diagramImageUrl: KB_URL,
        diagramText: 'Circle crop',
        diagramVerifyStatus: 'skipped',
      },
    ]);
  });

  it('keeps unique storage_uri values when image_url is missing', () => {
    const meta = kbFiguresToWorksheetMeta({
      imageUrl: null,
      diagrams: [
        { storage_uri: KB_URL, description: 'A' },
        { storage_uri: KB_URL_2, description: 'B' },
      ],
    });
    expect(meta.diagramImageUrls).toEqual([KB_URL, KB_URL_2]);
    expect(meta.diagramTextStatus).toBe('ready');
    expect(meta.diagramText).toBe('A\n\nB');
    expect(meta.diagrams.map((diagram) => diagram.label)).toEqual(['Figure 1', 'Figure 2']);
  });

  it('leaves questions with neither image_url nor diagrams empty', () => {
    const meta = kbFiguresToWorksheetMeta({
      imageUrl: null,
      imageRequired: false,
      diagrams: null,
    });
    expect(meta).toEqual({
      needsDiagram: false,
      diagramImageUrls: [],
      diagrams: [],
    });
  });

  it('sets needsDiagram when image_required is true even without a URL', () => {
    const meta = kbFiguresToWorksheetMeta({ imageRequired: true });
    expect(meta.needsDiagram).toBe(true);
    expect(meta.diagramImageUrls).toEqual([]);
  });
});
