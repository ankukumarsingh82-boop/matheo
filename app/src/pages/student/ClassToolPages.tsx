import { useParams } from 'react-router-dom';
import { ClassLayout } from '../../components/student/ClassLayout';
import { NotesListScreen } from '../../components/main/NotesListScreen';

export function ClassLibraryPage() {
  const { classId = '' } = useParams();

  return (
    <ClassLayout className="app-notes-screen">
      <NotesListScreen classId={classId} embedded />
    </ClassLayout>
  );
}
