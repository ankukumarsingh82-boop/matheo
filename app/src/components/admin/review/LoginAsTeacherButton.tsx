import { useAuth } from '../../../context/AuthContext';
import { apiErrorMessage } from '../../../lib/api';

export function LoginAsTeacherButton({
  teacherId,
  teacherName,
}: {
  teacherId: string;
  teacherName: string;
}) {
  const { impersonate } = useAuth();

  return (
    <button
      className="admin-review__login-as"
      onClick={() => {
        if (window.confirm(`Open ${teacherName}'s workspace? Your actions will be recorded.`)) {
          void impersonate(teacherId, { asAdmin: true }).catch((error) => {
            window.alert(apiErrorMessage(error));
          });
        }
      }}
      type="button"
    >
      Login as
    </button>
  );
}
