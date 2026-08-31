import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, FileUp, Images, Trash2, X } from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import MathText from '../../components/MathText';
import StudentAssignmentQuestions from '../../components/student/StudentAssignmentQuestions';
import { StudentGradingReportPanel } from '../../components/student/StudentGradingReportPanel';
import { StudentGradingProgressModal } from '../../components/student/StudentGradingProgressModal';
import { DownloadGradingReportButton } from '../../components/grading/DownloadGradingReportButton';
import { fetchMe, fetchStudentClassPortal, fetchStudentGradingResult, submitStudentAssignment } from '../../lib/queries';
import { patchStudentClassPortalSubmission } from '../../lib/student-portal-cache';
import { openFileUrl } from '../../lib/utils';

const MAX_UPLOAD_SIZE_BYTES = 16 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const ACCEPTED_FILE_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

type PhotoPage = {
  id: string;
  file: File;
  previewUrl: string | null;
};

function hasUnsavedWork(answerText: string, pages: PhotoPage[], pdfFile: File | null) {
  return Boolean(answerText.trim() || pages.length || pdfFile);
}

export default function ClassHomeworkAttemptPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { classId = '', assignmentId = '' } = useParams();
  const [answerText, setAnswerText] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PhotoPage[]>([]);
  const [fileError, setFileError] = useState('');
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showGradingModal, setShowGradingModal] = useState(false);
  const [gradingAwaiting, setGradingAwaiting] = useState(false);
  const [showGradedCopy, setShowGradedCopy] = useState(false);
  const shouldAutoReflectRef = useRef(false);
  const retakePageIdRef = useRef<string | null>(null);
  const retakeInputRef = useRef<HTMLInputElement | null>(null);

  const portal = useQuery({
    queryKey: ['student-class-portal', classId],
    queryFn: () => fetchStudentClassPortal(classId),
    enabled: !!classId,
    refetchOnMount: 'always',
  });
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });

  const assignment = useMemo(
    () => portal.data?.assignments.find((item) => item.id === assignmentId) ?? null,
    [assignmentId, portal.data?.assignments],
  );

  const gradingFailed = assignment?.submission?.gradingStatus === 'FAILED';
  const gradingInProgress = assignment?.submission?.gradingStatus === 'QUEUED'
    || assignment?.submission?.gradingStatus === 'PROCESSING';
  const gradingComplete = assignment?.submission?.gradingStatus === 'COMPLETED';
  const released = Boolean(assignment?.submission?.releasedToStudentAt);
  const submitted = assignment?.submission?.status === 'SUBMITTED'
    || assignment?.submission?.status === 'GRADED'
    || assignment?.submission?.status === 'RETURNED';

  const gradedView = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('graded') === '1' || location.hash === '#student-graded-report';
  }, [location.hash, location.search]);

  const gradingResult = useQuery({
    queryKey: ['student-grading-result', classId, assignmentId, 'en'],
    queryFn: () => fetchStudentGradingResult(classId, assignmentId, 'en'),
    enabled: released,
    retry: false,
  });

  useEffect(() => {
    if (!gradingInProgress && !gradingComplete && !released && !gradingAwaiting) return undefined;
    const pollMs = gradingAwaiting || gradingInProgress ? 2000 : 5000;
    const timer = window.setInterval(() => {
      void portal.refetch();
      if (gradingComplete || released) {
        void qc.invalidateQueries({ queryKey: ['student-grading-result', classId, assignmentId] });
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [assignmentId, classId, gradingAwaiting, gradingComplete, gradingInProgress, portal, qc, released]);

  useEffect(() => {
    if (gradingInProgress || gradingFailed || gradingComplete) {
      setGradingAwaiting(false);
    }
  }, [gradingComplete, gradingFailed, gradingInProgress]);

  useEffect(() => {
    if (gradingInProgress) {
      setShowGradingModal(true);
    }
  }, [gradingInProgress]);

  useEffect(() => {
    const shouldExpandGraded = gradedView;
    if (shouldExpandGraded && released) {
      setShowGradedCopy(true);
    }
  }, [gradedView, released]);

  useEffect(() => {
    if (gradingAwaiting || gradingInProgress) {
      shouldAutoReflectRef.current = true;
    }
  }, [gradingAwaiting, gradingInProgress]);

  useEffect(() => {
    if (!gradingComplete || !released || gradingFailed || !shouldAutoReflectRef.current) return;
    if (location.pathname.endsWith('/reflection')) return;
    if (gradedView) return;

    shouldAutoReflectRef.current = false;
    setShowGradingModal(false);
    navigate(`/app/classes/${classId}/homework/${assignmentId}/reflection`, { replace: true });
  }, [
    assignmentId,
    classId,
    gradingComplete,
    released,
    gradingFailed,
    location.pathname,
    gradedView,
    navigate,
  ]);

  useEffect(() => {
    if (!showGradedCopy || !released) return;
    window.requestAnimationFrame(() => {
      document.getElementById('student-graded-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [released, showGradedCopy]);

  const submit = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      const text = answerText.trim();
      if (text) formData.set('answerText', text);

      if (pdfFile) {
        formData.append('files', pdfFile);
        formData.append('pageNumbers', JSON.stringify([1]));
      } else if (pages.length) {
        pages.forEach((page, index) => {
          formData.append('files', page.file);
        });
        formData.append('pageNumbers', JSON.stringify(pages.map((_, index) => index + 1)));
      }

      return submitStudentAssignment(classId, assignmentId, formData);
    },
    onSuccess: async (result) => {
      await qc.cancelQueries({ queryKey: ['student-class-portal', classId] });
      patchStudentClassPortalSubmission(qc, classId, assignmentId, result.submission);
      setGradingAwaiting(true);
      setShowGradingModal(true);
      await qc.invalidateQueries({ queryKey: ['student-class-portal', classId] });
      await qc.invalidateQueries({ queryKey: ['student-classes'] });
      document.getElementById('student-grading-status')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  });

  const validateFile = (file: File) => {
    const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
    const isAcceptedType =
      ACCEPTED_FILE_TYPES.has(file.type) ||
      (file.type === '' && ACCEPTED_FILE_EXTENSIONS.includes(extension));

    if (!isAcceptedType) return 'Upload PDF, PNG, JPG, or WEBP only.';
    if (file.size > MAX_UPLOAD_SIZE_BYTES) return 'File must be 16 MB or smaller.';
    return '';
  };

  const handlePdfChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setFileError('Upload one PDF only. For multi-page work, take photos of each page.');
      return;
    }

    const error = validateFile(file);
    if (error) {
      setFileError(error);
      return;
    }

    setFileError('');
    setPdfFile(file);
    setPages((current) => {
      current.forEach((page) => {
        if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
      });
      return [];
    });
  };

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!selected.length) return;

    const nextPages: PhotoPage[] = [];
    for (const file of selected) {
      if (!file.type.startsWith('image/') && !file.name.match(/\.(png|jpe?g|webp)$/i)) {
        setFileError('Choose photos for multi-page upload. Use Upload PDF for a single PDF.');
        return;
      }
      const error = validateFile(file);
      if (error) {
        setFileError(error);
        return;
      }
      nextPages.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      });
    }

    setFileError('');
    setPdfFile(null);
    setPages((current) => [...current, ...nextPages]);
  };

  const removePage = (id: string) => {
    setPages((current) => {
      const target = current.find((page) => page.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return current.filter((page) => page.id !== id);
    });
  };

  const startRetakePage = (id: string) => {
    retakePageIdRef.current = id;
    retakeInputRef.current?.click();
  };

  const handleRetakeChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    const pageId = retakePageIdRef.current;
    event.target.value = '';
    retakePageIdRef.current = null;
    if (!file || !pageId) return;

    if (!file.type.startsWith('image/')) {
      setFileError('Retake must be a photo.');
      return;
    }
    const error = validateFile(file);
    if (error) {
      setFileError(error);
      return;
    }

    setFileError('');
    setPages((current) => current.map((page) => {
      if (page.id !== pageId) return page;
      if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
      return {
        ...page,
        file,
        previewUrl: URL.createObjectURL(file),
      };
    }));
  };

  const requestExit = () => {
    if (hasUnsavedWork(answerText, pages, pdfFile)) {
      setShowExitConfirm(true);
      return;
    }
    navigate(`/app/classes/${classId}/homework`);
  };

  const canSubmit = Boolean(pdfFile || pages.length) && !fileError && !gradingInProgress;

  if (portal.isLoading) {
    return (
      <div className="student-attempt-shell">
        <div className="student-attempt-shell__bar">
          <button className="student-attempt-shell__exit" onClick={requestExit} type="button">
            <ArrowLeft size={16} />
            Exit attempt
          </button>
        </div>
        <div className="student-attempt-shell__body">Loading assignment…</div>
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="student-attempt-shell">
        <div className="student-attempt-shell__bar">
          <button
            className="student-attempt-shell__exit"
            onClick={() => navigate(`/app/classes/${classId}/homework`)}
            type="button"
          >
            <ArrowLeft size={16} />
            Back to homework
          </button>
        </div>
        <div className="student-attempt-shell__body">
          {portal.error ? 'Could not load this assignment.' : 'Assignment not found.'}
        </div>
      </div>
    );
  }

  return (
    <div className={['student-attempt-shell', gradedView && released ? 'student-attempt-shell--graded-view' : ''].filter(Boolean).join(' ')}>
      <div className="student-attempt-shell__bar">
        <button
          className="student-attempt-shell__exit"
          onClick={() => {
            if (gradedView && released) {
              navigate(`/app/classes/${classId}/homework/${assignmentId}/reflection`);
              return;
            }
            requestExit();
          }}
          type="button"
        >
          <ArrowLeft size={16} />
          {gradedView && released ? 'Back to reflection' : 'Exit attempt'}
        </button>
        <Badge className="student-attempt-shell__assignment-badge" variant="outline">
          {assignment.title}
        </Badge>
      </div>

      <div className="student-attempt-shell__body">
        {!(gradedView && released) ? (
        <section className="student-attempt-panel">
          <header className="student-attempt-panel__header">
            <h1><MathText text={assignment.title} /></h1>
            {assignment.totalMarks ? <span>{assignment.totalMarks} marks</span> : null}
          </header>

          <div className="student-attempt-panel__instructions">
            <StudentAssignmentQuestions
              instructions={assignment.instructions}
              questions={assignment.questions}
            />
          </div>

          {assignment.fileUrl ? (
            <button className="student-inline-link" type="button" onClick={() => openFileUrl(assignment.fileUrl)}>
              Open PDF attachment
            </button>
          ) : null}

          {assignment.dueAt ? (
            <p className="student-attempt-due">
              Due: {new Date(assignment.dueAt).toLocaleString('en-IN')}
            </p>
          ) : null}
        </section>
        ) : null}

        <section className="student-attempt-submit" id="student-grading-status">
          {submitted ? (
            <>
              {!(gradedView && released) ? (
                <>
              <h2>Submitted</h2>
              <p>
                {gradingFailed
                  ? 'Your files were saved. See the grading status below for details.'
                  : gradingInProgress
                  ? 'Your answer sheet was received. AI grading is in progress.'
                  : released
                    ? 'Grading is complete. View your learning reflection or open your graded copy when you are ready.'
                    : gradingComplete
                      ? 'Your answer sheet was received. Your teacher will release your graded copy and learning reflection after review.'
                      : 'Your answer sheet was received. Your teacher will release results after review.'}
              </p>

              {released ? (
                <div className="student-attempt-top-actions">
                  <Button
                    onClick={() => navigate(`/app/classes/${classId}/homework/${assignmentId}/reflection`)}
                    type="button"
                  >
                    View Learning Reflection
                  </Button>
                  {!showGradedCopy ? (
                    <Button onClick={() => setShowGradedCopy(true)} type="button" variant="outline">
                      View graded copy
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {assignment.submission?.answerCopies?.length ? (
                <div className="student-attempt-submission-files">
                  <h3>Your submitted files</h3>
                  <ul>
                    {assignment.submission.answerCopies.map((copy) => (
                      <li key={copy.id}>
                        {copy.fileUrl ? (
                          <button className="student-inline-link" type="button" onClick={() => openFileUrl(copy.fileUrl)}>
                            {copy.fileName ?? 'Answer sheet'}
                          </button>
                        ) : (
                          <span>{copy.fileName ?? 'Answer sheet'}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
                </>
              ) : (
                <header className="student-attempt-graded-view__header">
                  <h1>Graded copy</h1>
                  <p>Per-question feedback and marks for {assignment.title}</p>
                </header>
              )}

              {released ? (
                <div className="student-attempt-graded-copy-toggle">
                  {(showGradedCopy || gradedView) ? (
                    <div className="student-attempt-graded-report" id="student-graded-report">
                      <div className="student-attempt-graded-report__head">
                        {!(gradedView && released) ? <h3>Graded copy</h3> : null}
                        {gradingResult.data?.report ? (
                          <DownloadGradingReportButton
                            label="Download PDF"
                            result={gradingResult.data}
                            studentId={me.data?.id ?? 'student'}
                            studentName={me.data?.name ?? 'Student'}
                          />
                        ) : null}
                      </div>
                      <StudentGradingReportPanel
                        assignmentId={assignmentId}
                        classId={classId}
                        compact
                        gradingError={assignment.submission?.gradingError}
                        gradingStatus={assignment.submission?.gradingStatus}
                        released={released}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                <StudentGradingReportPanel
                  assignmentId={assignmentId}
                  classId={classId}
                  gradingError={assignment.submission?.gradingError}
                  gradingStatus={assignment.submission?.gradingStatus}
                  onReopenGradingProgress={gradingInProgress ? () => setShowGradingModal(true) : undefined}
                  released={released}
                />
              )}

              {!(gradedView && released) ? (
                <>
              <div className="student-attempt-submit__actions">
                <Button onClick={() => navigate(`/app/classes/${classId}/homework`)} type="button" variant="outline">
                  Back to homework
                </Button>
                {released ? (
                  <Button onClick={() => navigate(`/app/classes/${classId}/results`)} type="button">
                    Open results page
                  </Button>
                ) : null}
              </div>

              {!gradingInProgress ? (
                <div className="student-attempt-resubmit">
                  <h3>Replace answer sheet</h3>
                  <p>Upload one PDF, or take multiple photos — one per page. Retake any unclear page before submitting.</p>

                  <textarea
                    className="student-assignment-card__textarea"
                    onChange={(event) => setAnswerText(event.target.value)}
                    placeholder="Optional note for your teacher"
                    value={answerText}
                  />

                  <div className="student-attempt-submit__modes">
                    <label className="student-upload-row">
                      <span className="student-upload-chip"><FileUp size={14} /> Upload PDF</span>
                      <input accept=".pdf,application/pdf" onChange={handlePdfChange} type="file" />
                    </label>

                    <label className="student-upload-row">
                      <span className="student-upload-chip"><Camera size={14} /> Take photo</span>
                      <input
                        accept="image/*"
                        capture="environment"
                        onChange={handlePhotoChange}
                        type="file"
                      />
                    </label>

                    <label className="student-upload-row">
                      <span className="student-upload-chip"><Images size={14} /> Choose photos</span>
                      <input accept="image/*" multiple onChange={handlePhotoChange} type="file" />
                    </label>
                  </div>

                  <input
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={handleRetakeChange}
                    ref={retakeInputRef}
                    type="file"
                  />

                  {pdfFile ? (
                    <div className="student-attempt-file-row">
                      <Badge variant="outline">{pdfFile.name}</Badge>
                      <button onClick={() => setPdfFile(null)} type="button"><Trash2 size={14} /></button>
                    </div>
                  ) : null}

                  {pages.length ? (
                    <div className="student-attempt-pages">
                      {pages.map((page, index) => (
                        <div className="student-attempt-page" key={page.id}>
                          <div className="student-attempt-page__head">
                            <strong>{`Page ${index + 1}`}</strong>
                            <div className="student-attempt-page__actions">
                              <button onClick={() => startRetakePage(page.id)} type="button">Retake</button>
                              <button onClick={() => removePage(page.id)} type="button"><X size={14} /></button>
                            </div>
                          </div>
                          {page.previewUrl ? (
                            <img alt={`Page ${index + 1}`} className="student-attempt-page__preview" src={page.previewUrl} />
                          ) : (
                            <div className="student-attempt-page__filename">{page.file.name}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {fileError ? <div className="student-assignment-card__error">{fileError}</div> : null}
                  {submit.isError ? <div className="student-assignment-card__error">Submission failed. Try again.</div> : null}

                  <Button disabled={!canSubmit || submit.isPending} onClick={() => submit.mutate()} type="button">
                    {submit.isPending ? 'Uploading…' : 'Replace answer sheet'}
                  </Button>
                </div>
              ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
          <h2>Upload your answer sheet</h2>
          <p>Upload one PDF, or take multiple photos — one per page. Retake any unclear page before submitting.</p>

          <textarea
            className="student-assignment-card__textarea"
            onChange={(event) => setAnswerText(event.target.value)}
            placeholder="Optional note for your teacher"
            value={answerText}
          />

          <div className="student-attempt-submit__modes">
            <label className="student-upload-row">
              <span className="student-upload-chip"><FileUp size={14} /> Upload PDF</span>
              <input accept=".pdf,application/pdf" onChange={handlePdfChange} type="file" />
            </label>

            <label className="student-upload-row">
              <span className="student-upload-chip"><Camera size={14} /> Take photo</span>
              <input
                accept="image/*"
                capture="environment"
                onChange={handlePhotoChange}
                type="file"
              />
            </label>

            <label className="student-upload-row">
              <span className="student-upload-chip"><Images size={14} /> Choose photos</span>
              <input accept="image/*" multiple onChange={handlePhotoChange} type="file" />
            </label>
          </div>

          <input
            accept="image/*"
            capture="environment"
            hidden
            onChange={handleRetakeChange}
            ref={retakeInputRef}
            type="file"
          />

          {pdfFile ? (
            <div className="student-attempt-file-row">
              <Badge variant="outline">{pdfFile.name}</Badge>
              <button onClick={() => setPdfFile(null)} type="button"><Trash2 size={14} /></button>
            </div>
          ) : null}

          {pages.length ? (
            <div className="student-attempt-pages">
              {pages.map((page, index) => (
                <div className="student-attempt-page" key={page.id}>
                  <div className="student-attempt-page__head">
                    <strong>{`Page ${index + 1}`}</strong>
                    <div className="student-attempt-page__actions">
                      <button onClick={() => startRetakePage(page.id)} type="button">Retake</button>
                      <button onClick={() => removePage(page.id)} type="button"><X size={14} /></button>
                    </div>
                  </div>
                  {page.previewUrl ? (
                    <img alt={`Page ${index + 1}`} className="student-attempt-page__preview" src={page.previewUrl} />
                  ) : (
                    <div className="student-attempt-page__filename">{page.file.name}</div>
                  )}
                </div>
              ))}
            </div>
          ) : null}

          {fileError ? <div className="student-assignment-card__error">{fileError}</div> : null}
          {submit.isError ? <div className="student-assignment-card__error">Submission failed. Try again.</div> : null}

          <Button disabled={!canSubmit || submit.isPending} onClick={() => submit.mutate()} type="button">
            {submit.isPending ? 'Submitting…' : 'Submit homework'}
          </Button>
            </>
          )}
        </section>
      </div>

      <StudentGradingProgressModal
        gradingError={assignment?.submission?.gradingError}
        gradingStatus={
          gradingAwaiting && !gradingInProgress && !gradingFailed && !gradingComplete
            ? 'QUEUED'
            : assignment?.submission?.gradingStatus
        }
        gradingProgress={assignment?.submission?.gradingProgress ?? null}
        onContinueInBackground={() => {
          if (released) {
            shouldAutoReflectRef.current = false;
          }
          setShowGradingModal(false);
        }}
        onViewReflection={
          released
            ? () => {
                setShowGradingModal(false);
                navigate(`/app/classes/${classId}/homework/${assignmentId}/reflection`);
              }
            : undefined
        }
        open={showGradingModal && (gradingAwaiting || gradingInProgress || gradingFailed || gradingComplete)}
        questionCount={assignment?.questions?.length ?? null}
        released={released}
      />

      {showExitConfirm ? (
        <div className="student-attempt-dialog" role="dialog" aria-modal="true">
          <div className="student-attempt-dialog__panel">
            <h3>Discard your work and exit?</h3>
            <p>You have unsaved photos or notes. Leaving now will discard them.</p>
            <div className="student-attempt-dialog__actions">
              <Button onClick={() => setShowExitConfirm(false)} type="button" variant="outline">
                Cancel
              </Button>
              <Button
                onClick={() => navigate(`/app/classes/${classId}/homework`)}
                type="button"
                variant="destructive"
              >
                Discard and exit
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
