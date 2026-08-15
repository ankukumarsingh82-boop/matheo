import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatWorksheetApiError,
  WORKSHEET_API_UNREACHABLE_MESSAGE,
} from '../corrector/worksheet-api-error.ts';

describe('formatWorksheetApiError', () => {
  it('rewrites Express Cannot POST 404s', () => {
    assert.equal(
      formatWorksheetApiError(
        'Cannot POST /api/v1/teacher/classes/x/worksheets/upload/extract-stream',
        404,
      ),
      WORKSHEET_API_UNREACHABLE_MESSAGE,
    );
  });

  it('rewrites failed fetch / 502', () => {
    assert.equal(formatWorksheetApiError('Failed to fetch'), WORKSHEET_API_UNREACHABLE_MESSAGE);
    assert.equal(formatWorksheetApiError('Bad Gateway', 502), WORKSHEET_API_UNREACHABLE_MESSAGE);
  });

  it('keeps real extract errors', () => {
    assert.equal(formatWorksheetApiError('Upload file is required.', 400), 'Upload file is required.');
  });
});
