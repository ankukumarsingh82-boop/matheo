import { isDirectImageUrl, toAuthFileApiPath } from './auth-file-url';

const KB_FIGURE =
  'https://vedorakbdiag.blob.core.windows.net/diagrams/worksheet_simple/doc/q/d1.png';
const APP_UPLOAD =
  'https://mathemafilesprod01.blob.core.windows.net/uploads/teacher/diagram.png';

describe('isDirectImageUrl', () => {
  it('treats vedorakbdiag KB diagrams as direct <img src>', () => {
    expect(isDirectImageUrl(KB_FIGURE)).toBe(true);
    expect(toAuthFileApiPath(KB_FIGURE)).toBeNull();
  });

  it('still proxies app storage uploads on mathemafilesprod01', () => {
    expect(isDirectImageUrl(APP_UPLOAD)).toBe(false);
    expect(toAuthFileApiPath(APP_UPLOAD)).toBe('files/teacher/diagram.png');
  });
});
