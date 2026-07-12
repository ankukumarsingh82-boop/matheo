import { useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { extractGradeAssistQuestions } from '../../../lib/corrector/grade-assist-stream';
import { normalizeExtractedQuestions } from '../../../lib/grade-assist/marks';
import type { GradeAssistExtractedQuestion } from '../../../lib/grade-assist/types';

type GradeAssistStepExtractProps = {
  classId: string;
  disabled?: boolean;
  onComplete: (questions: GradeAssistExtractedQuestion[]) => void;
};

export function GradeAssistStepExtract({
  classId,
  disabled,
  onComplete,
}: GradeAssistStepExtractProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | null) => {
    if (!file || busy || disabled) return;
    setError(null);
    setBusy(true);
    setProgress('Upload received — reading question paper…');

    try {
      const setup = await extractGradeAssistQuestions(classId, file, {
        onProgress: setProgress,
      });
      const questions = normalizeExtractedQuestions(
        setup.questions as unknown as Array<Record<string, unknown>>,
      );
      if (!questions.length) {
        throw new Error('No questions detected in the uploaded file.');
      }
      onComplete(questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Question extraction failed.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Step 1 — Upload question paper</h2>
          <p className="teacher-muted">
            Upload a PDF or photos of the question paper. AI will detect each question automatically.
          </p>
        </div>
      </div>

      <label className="teacher-upload-dropzone">
        <span className="teacher-upload-dropzone__icon">
          {busy ? <Loader2 className="teacher-spin" size={22} /> : <FileUp size={22} />}
        </span>
        <strong>{busy ? 'Extracting questions…' : 'Choose question paper'}</strong>
        <span className="teacher-muted">PDF, JPG, PNG, or WEBP — up to 12 MB</span>
        <input
          accept=".pdf,.png,.jpg,.jpeg,.webp,image/*"
          disabled={busy || disabled}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            void handleFile(file);
            event.target.value = '';
          }}
          ref={inputRef}
          type="file"
        />
      </label>

      {progress ? <p className="teacher-muted">{progress}</p> : null}
      {error ? <p className="teacher-error">{error}</p> : null}

      {!busy ? (
        <Button onClick={() => inputRef.current?.click()} type="button" variant="outline">
          Select file
        </Button>
      ) : null}
    </section>
  );
}
