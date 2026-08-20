import { quickDiagramDescribeAction } from './quick-diagram-describe';

const FIGURE_URL =
  'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q/d1.png';

describe('quickDiagramDescribeAction', () => {
  it('keeps KB captions on Quick Generate questions and skips GPT', () => {
    expect(
      quickDiagramDescribeAction({
        questionRef: 'kb-1',
        metadata: {
          mode: 'quick',
          diagramText: 'Circle with centre O',
          diagrams: [{ diagramImageUrl: FIGURE_URL, diagramText: 'Circle with centre O' }],
        },
      }),
    ).toBe('keep-kb');
  });

  it('skips GPT when Quick Generate has figures but no KB caption', () => {
    expect(
      quickDiagramDescribeAction({
        questionRef: 'kb-1',
        metadata: {
          mode: 'quick',
          diagramImageUrls: [FIGURE_URL],
        },
      }),
    ).toBe('skip-empty');
  });

  it('still GPT-describes uploaded worksheets without a KB caption', () => {
    expect(
      quickDiagramDescribeAction({
        questionRef: null,
        metadata: {
          mode: 'extract',
          diagramImageUrls: [FIGURE_URL],
        },
      }),
    ).toBe('describe');
  });
});
