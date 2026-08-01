import { useParams } from 'react-router-dom';
import { ClassLayout } from '../../components/student/ClassLayout';
import { NotesListScreen } from '../../components/main/NotesListScreen';
import { MocksScreen } from '../../components/main/MocksScreen';

export function ClassLibraryPage() {
  return (
    <ClassLayout className="app-notes-screen">
      <NotesListScreen embedded />
    </ClassLayout>
  );
}

export function ClassTestsPage() {
  const { classId = '' } = useParams();
  const basePath = `/app/classes/${classId}/mocks`;

  return (
    <ClassLayout>
      <MocksScreen basePath={basePath} embedded />
    </ClassLayout>
  );
}
