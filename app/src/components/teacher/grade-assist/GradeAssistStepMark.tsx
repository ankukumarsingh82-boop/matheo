import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, FileUp, Loader2, Plus, Trash2, Users, Images } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { markGradeAssistCandidates } from '../../../lib/corrector/grade-assist-stream';
import { buildGradingSetup } from '../../../lib/grade-assist/types';
import { fetchClassStudents } from '../../../lib/queries';
import type { GradeAssistCandidateUpload, GradeAssistExtractedQuestion, GradeAssistMarkRow } from '../../../lib/grade-assist/types';
import type { CandidateMarkResult } from '../../../types/wizard';
import { GradeAssistCandidateResults } from './GradeAssistCandidateResults';

type GradeAssistStepMarkProps = {
  classId: string;
  questions: GradeAssistExtractedQuestion[];
  marks: GradeAssistMarkRow[];
  onBack: () => void;
  onRestart: () => void;
};

function createCandidate(index: number): GradeAssistCandidateUpload {
  const id = `candidate-${index}-${crypto.randomUUID().slice(0, 8)}`;
  return { id, name: `Student ${index}`, files: [] };
}

export function GradeAssistStepMark({
  classId,
  questions,
  marks,
  onBack,
  onRestart,
}: GradeAssistStepMarkProps) {
  const students = useQuery({
    queryKey: ['class-students', classId],
    queryFn: () => fetchClassStudents(classId),
  });

  const [candidates, setCandidates] = useState<GradeAssistCandidateUpload[]>(() => [createCandidate(1)]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CandidateMarkResult[] | null>(null);

  const canSubmit = useMemo(
    () => candidates.every((candidate) => candidate.name.trim() && candidate.files.length > 0),
    [candidates],
  );

  const addCandidate = () => {
    setCandidates((rows) => [...rows, createCandidate(rows.length + 1)]);
  };

  const removeCandidate = (id: string) => {
    setCandidates((rows) => (rows.length <= 1 ? rows : rows.filter((row) => row.id !== id)));
  };

  const updateName = (id: string, name: string) => {
    setCandidates((rows) => rows.map((row) => (row.id === id ? { ...row, name } : row)));
  };

  const addFiles = (id: string, fileList: FileList | null) => {
    if (!fileList?.length) return;
    const nextFiles = Array.from(fileList);
    setCandidates((rows) =>
      rows.map((row) =>
        row.id === id ? { ...row, files: [...row.files, ...nextFiles] } : row,
      ),
    );
  };

  const removeFile = (candidateId: string, index: number) => {
    setCandidates((rows) =>
      rows.map((row) =>
        row.id === candidateId
          ? { ...row, files: row.files.filter((_, fileIndex) => fileIndex !== index) }
          : row,
      ),
    );
  };

  const applyRosterName = (candidateId: string, studentName: string) => {
    updateName(candidateId, studentName);
  };

  const handleSubmit = async () => {
    if (!canSubmit || busy) return;
    setError(null);
    setBusy(true);
    setProgress('Upload received — starting grading…');
    setResults(null);

    try {
      const setup = buildGradingSetup(questions, marks);
      const formData = new FormData();
      formData.set('setup', JSON.stringify(setup));
      formData.set(
        'candidates',
        JSON.stringify(
          candidates.map((candidate) => ({
            candidateId: candidate.id,
            candidateName: candidate.name.trim(),
          })),
        ),
      );

      for (const candidate of candidates) {
        for (const file of candidate.files) {
          formData.append(`answerSheet_${candidate.id}`, file, file.name);
        }
      }

      const graded = await markGradeAssistCandidates(classId, formData, {
        onProgress: setProgress,
      });
      setResults(graded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grading failed.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (results?.length) {
    return (
      <section className="teacher-stack">
        <div className="teacher-panel teacher-inline-actions">
          <div>
            <h2>Grading complete</h2>
            <p className="teacher-muted">{results.length} answer sheet(s) graded.</p>
          </div>
          <Button onClick={onRestart} type="button" variant="outline">
            Grade another set
          </Button>
        </div>
        <GradeAssistCandidateResults results={results} testName="Grade Assist" />
      </section>
    );
  }

  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Step 3 — Upload answer sheets</h2>
          <p className="teacher-muted">
            Add one row per student. Upload a PDF or photo pages for each answer sheet.
          </p>
        </div>
      </div>

      {students.data?.length ? (
        <div className="teacher-grade-assist-roster">
          <span className="teacher-grade-assist-roster__label">
            <Users size={14} />
            Quick fill from class roster
          </span>
          <div className="teacher-grade-assist-roster__chips">
            {students.data.slice(0, 12).map((student) => (
              <button
                className="teacher-grade-assist-roster__chip"
                key={student.id}
                onClick={() => {
                  const empty = candidates.find((row) => !row.name.trim() || row.name.startsWith('Student '));
                  if (empty) {
                    applyRosterName(empty.id, student.name ?? student.email ?? 'Student');
                    return;
                  }
                  setCandidates((rows) => [
                    ...rows,
                    { id: student.id, name: student.name ?? student.email ?? 'Student', files: [] },
                  ]);
                }}
                type="button"
              >
                {student.name ?? student.email}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="teacher-stack">
        {candidates.map((candidate, index) => (
          <article className="teacher-grade-assist-candidate" key={candidate.id}>
            <div className="teacher-grade-assist-candidate__head">
              <strong>Candidate {index + 1}</strong>
              <button
                aria-label="Remove candidate"
                className="teacher-icon-button"
                disabled={candidates.length <= 1 || busy}
                onClick={() => removeCandidate(candidate.id)}
                type="button"
              >
                <Trash2 size={14} />
              </button>
            </div>

            <label>
              <span>Name</span>
              <Input
                disabled={busy}
                onChange={(event) => updateName(candidate.id, event.target.value)}
                placeholder="Student name"
                value={candidate.name}
              />
            </label>

            <div className="teacher-grade-assist-candidate__uploads">
              <label className="teacher-upload-chip">
                <FileUp size={14} />
                Upload PDF
                <input
                  accept=".pdf,application/pdf"
                  disabled={busy}
                  hidden
                  onChange={(event) => {
                    addFiles(candidate.id, event.target.files);
                    event.target.value = '';
                  }}
                  type="file"
                />
              </label>
              <label className="teacher-upload-chip">
                <Camera size={14} />
                Take photo
                <input
                  accept="image/*"
                  capture="environment"
                  disabled={busy}
                  hidden
                  onChange={(event) => {
                    addFiles(candidate.id, event.target.files);
                    event.target.value = '';
                  }}
                  type="file"
                />
              </label>
              <label className="teacher-upload-chip">
                <Images size={14} />
                Choose photos
                <input
                  accept="image/*"
                  disabled={busy}
                  hidden
                  multiple
                  onChange={(event) => {
                    addFiles(candidate.id, event.target.files);
                    event.target.value = '';
                  }}
                  type="file"
                />
              </label>
            </div>

            {candidate.files.length ? (
              <ul className="teacher-grade-assist-candidate__files">
                {candidate.files.map((file, fileIndex) => (
                  <li key={`${file.name}-${file.size}-${fileIndex}`}>
                    <span>{file.name}</span>
                    <button
                      aria-label="Remove file"
                      disabled={busy}
                      onClick={() => removeFile(candidate.id, fileIndex)}
                      type="button"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="teacher-muted">
                Take photos one by one, or choose multiple photos from your gallery.
              </p>
            )}
          </article>
        ))}
      </div>

      <div className="teacher-inline-actions">
        <Button disabled={busy} onClick={addCandidate} type="button" variant="outline">
          <Plus size={14} />
          Add candidate
        </Button>
      </div>

      {progress ? (
        <p className="teacher-muted">
          <Loader2 className="teacher-spin" size={14} />
          {' '}
          {progress}
        </p>
      ) : null}
      {error ? <p className="teacher-error">{error}</p> : null}

      <div className="teacher-inline-actions">
        <Button disabled={busy} onClick={onBack} type="button" variant="outline">
          Back
        </Button>
        <Button disabled={!canSubmit || busy} onClick={() => void handleSubmit()} type="button">
          {busy ? 'Grading…' : 'Start AI grading'}
        </Button>
      </div>
    </section>
  );
}
