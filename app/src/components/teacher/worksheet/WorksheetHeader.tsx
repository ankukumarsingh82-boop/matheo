type WorksheetHeaderProps = {
  title: string;
  classLevel?: string | null;
  subject?: string | null;
  isEditing: boolean;
  saving: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onTitleChange: (value: string) => void;
};

export default function WorksheetHeader({
  title,
  classLevel,
  subject,
  isEditing,
  saving,
  onEdit,
  onSave,
  onCancel,
  onTitleChange,
}: WorksheetHeaderProps) {
  return (
    <header className="ws-header">
      <div className="ws-header__row">
        <div style={{ flex: 1, minWidth: 0 }}>
          {isEditing ? (
            <input
              className="ws-header__title-input"
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
            />
          ) : (
            <h2 className="ws-header__title">{title}</h2>
          )}
          <div className="ws-header__badges">
            {classLevel ? <span className="ws-badge">{classLevel}</span> : null}
            {subject ? <span className="ws-badge">{subject}</span> : null}
          </div>
        </div>
        <div className="ws-header__actions">
          {isEditing ? (
            <>
              <button className="ws-btn" onClick={onCancel} type="button">
                Cancel
              </button>
              <button className="ws-btn ws-btn--primary" disabled={saving} onClick={onSave} type="button">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          ) : (
            <button className="ws-btn" onClick={onEdit} type="button">
              Edit
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
