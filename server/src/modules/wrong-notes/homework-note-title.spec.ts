import { formatHomeworkNoteTitle, homeworkQuestionIdFromSource } from './homework-note-title';

describe('homework-note-title', () => {
  it('parses worksheet question ids from Problem.source', () => {
    expect(
      homeworkQuestionIdFromSource('homework:worksheetQuestion:4423614f-03d3-4027-b435-85a89b5237d3'),
    ).toBe('4423614f-03d3-4027-b435-85a89b5237d3');
    expect(homeworkQuestionIdFromSource('Manual Wrong Note')).toBeNull();
  });

  it('prefers assignment title + question number', () => {
    expect(
      formatHomeworkNoteTitle({
        assignmentTitle: 'Amit Sir paper',
        draftTitle: 'Worksheet',
        questionNumber: '3',
      }),
    ).toBe('Amit Sir paper · Q3');
  });

  it('falls back to draft title, then Homework · Qn', () => {
    expect(
      formatHomeworkNoteTitle({
        assignmentTitle: '  ',
        draftTitle: 'Class 6 angles',
        questionNumber: '2',
      }),
    ).toBe('Class 6 angles · Q2');
    expect(formatHomeworkNoteTitle({ questionNumber: '5' })).toBe('Homework · Q5');
    expect(formatHomeworkNoteTitle({})).toBe('Homework question');
  });
});
