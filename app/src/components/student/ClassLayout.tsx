import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold } from '../main/AppScaffold';
import { ClassSidebar } from './ClassSidebar';

export function ClassLayout({ children, className }: { children: ReactNode; className?: string }) {
  const navigate = useNavigate();

  return (
    <div className="student-class-shell">
      <div className="student-class-chrome">
        <button
          className="student-class-chrome__back"
          onClick={() => navigate('/app')}
          type="button"
        >
          <ArrowLeft size={16} />
          Back to classes
        </button>
      </div>
      <AppScaffold className={className} footer={<ClassSidebar />}>
        {children}
      </AppScaffold>
    </div>
  );
}
