import { useRef } from 'react';
import { Camera, FileUp, X } from 'lucide-react';

export type QueuedWorkUpload = { file: File; previewUrl: string | null };

const MAX_FILES = 10;

type Props = {
  uploads: QueuedWorkUpload[];
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  onClearFiles: () => void;
  studentWork: string;
  onStudentWorkChange: (value: string) => void;
  disabled?: boolean;
  inputIdPrefix: string;
};

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function AssessmentWorkUpload({
  uploads,
  onAddFiles,
  onRemoveFile,
  onClearFiles,
  studentWork,
  onStudentWorkChange,
  disabled,
  inputIdPrefix,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputId = `${inputIdPrefix}-camera`;
  const fileInputId = `${inputIdPrefix}-file`;
  const hasUploads = uploads.length > 0;

  return (
    <div className="stitch-assessment-upload">
      <p className="stitch-assessment-upload__hint">
        Solve on your copy, then photograph or upload your work (up to {MAX_FILES} photos/PDFs).
        You can also type or paste an answer below.
      </p>

      <div
        className="stitch-card stitch-upload-card stitch-assessment-upload__drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!disabled) onAddFiles(Array.from(e.dataTransfer.files ?? []));
        }}
      >
        {hasUploads ? (
          <div className="stitch-upload-queue stitch-assessment-upload__queue">
            <div className="stitch-upload-queue__head">
              <span className="stitch-inline-note">{uploads.length}/{MAX_FILES} files queued</span>
              <button type="button" className="stitch-assessment-upload__clear" onClick={onClearFiles} disabled={disabled}>
                Clear all
              </button>
            </div>
            <div className="stitch-upload-queue__grid">
              {uploads.map((item, index) => (
                <div key={fileKey(item.file)} className="stitch-upload-queue__item">
                  <button
                    type="button"
                    className="stitch-upload-queue__remove"
                    aria-label="Remove file"
                    onClick={() => onRemoveFile(index)}
                    disabled={disabled}
                  >
                    <X size={14} />
                  </button>
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt={item.file.name} className="stitch-upload-queue__preview" />
                  ) : (
                    <div className="stitch-upload-queue__preview stitch-upload-queue__preview--file">PDF</div>
                  )}
                  <div className="stitch-upload-queue__name">{item.file.name}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="stitch-upload-card__copy">Drop files here, take a photo, or choose files below.</p>
        )}
      </div>

      <div className="stitch-assessment-upload__actions">
        <button
          type="button"
          className="stitch-assessment-upload__btn stitch-assessment-upload__btn--primary"
          disabled={disabled}
          onClick={() => document.getElementById(cameraInputId)?.click()}
        >
          <Camera size={16} />
          Take photo
        </button>
        <button
          type="button"
          className="stitch-assessment-upload__btn"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <FileUp size={16} />
          {hasUploads ? 'Add more' : 'Choose files'}
        </button>
      </div>

      <input
        id={cameraInputId}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        disabled={disabled}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        id={fileInputId}
        type="file"
        multiple
        accept="image/*,application/pdf"
        hidden
        disabled={disabled}
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.currentTarget.value = '';
        }}
      />

      <label className="stitch-assessment-upload__optional">
        <span>Typed answer (optional)</span>
        <textarea
          className="stitch-assessment-play__textarea"
          disabled={disabled}
          placeholder="Or type your step-by-step solution…"
          rows={4}
          value={studentWork}
          onChange={(e) => onStudentWorkChange(e.target.value)}
        />
      </label>
    </div>
  );
}

export function mergeWorkUploads(current: QueuedWorkUpload[], selected: File[]): QueuedWorkUpload[] {
  const seen = new Set(current.map((item) => fileKey(item.file)));
  const next = [...current];
  for (const file of selected) {
    const key = fileKey(file);
    if (seen.has(key) || next.length >= MAX_FILES) continue;
    seen.add(key);
    const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    next.push({ file, previewUrl });
  }
  return next;
}

export function releaseWorkUploads(uploads: QueuedWorkUpload[]) {
  uploads.forEach((item) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
}
