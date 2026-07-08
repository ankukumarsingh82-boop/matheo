import { useParams } from 'react-router-dom';
import GradingHub from '../components/teacher/assignment/GradingHub';

export default function TeacherAssignmentGradingPage() {
  const { classId = '', assignmentId = '' } = useParams();
  return <GradingHub assignmentId={assignmentId} classId={classId} />;
}
