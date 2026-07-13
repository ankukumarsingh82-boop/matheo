import { ServeFileController } from './teacher-classroom.controller';

describe('ServeFileController', () => {
  it('serves nested Express 5 wildcard path arrays through storage', async () => {
    const readUrl = jest.fn().mockResolvedValue({
      buffer: Buffer.from('pdf'),
      fileName: 'test.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 3,
    });
    const res = {
      setHeader: jest.fn(),
      send: jest.fn(),
    } as any;
    const controller = new ServeFileController({ readUrl } as any);

    await controller.serveFile(['student-submissions', 'class', 'assignment', 'user', 'test.pdf'], res);

    expect(readUrl).toHaveBeenCalledWith('/uploads/student-submissions/class/assignment/user/test.pdf');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'inline; filename="test.pdf"');
    expect(res.send).toHaveBeenCalledWith(Buffer.from('pdf'));
  });
});
