import type { QueryClient } from '@tanstack/react-query';
import type { StudentClassPortal, StudentPortalSubmission } from './queries';

export function patchStudentClassPortalSubmission(
  qc: QueryClient,
  classId: string,
  assignmentId: string,
  submission: StudentPortalSubmission,
) {
  qc.setQueryData<StudentClassPortal>(['student-class-portal', classId], (current) => {
    if (!current) return current;
    return {
      ...current,
      assignments: current.assignments.map((assignment) =>
        assignment.id === assignmentId
          ? { ...assignment, submission }
          : assignment,
      ),
    };
  });
}
