import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, FileUp, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AppScaffold, AppTopBar, EmptyState, MetricPanel, PageIntro, SectionHeading } from '../components/main/AppScaffold';
import { TabBar } from '../components/main/TabBar';
import MathText from '../components/MathText';
import {
  fetchStudentClassPortal,
  fetchStudentClasses,
  submitStudentAssignment,
  type StudentClassPortal,
} from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';
import { openFileUrl } from '../lib/utils';

const MAX_UPLOAD_SIZE_BYTES = 16 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const ACCEPTED_FILE_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

function backendMessage(error: any) {
  if (typeof error?.response?.data === 'string' && error.response.data.trim()) return error.response.data.trim();
  const message = error?.response?.data?.error?.message ?? error?.response?.data?.message ?? error?.message;
  return typeof message === 'string' && message.trim() ? message.trim() : 'Submission failed. Try again.';
}

function hasProcessingAiReview(data: StudentClassPortal | undefined) {
  return data?.assignments.some((assignment) => assignment.submission?.aiReview?.status === 'processing') ?? false;
}

export default function StudentClassesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const classes = useQuery({ queryKey: ['student-classes'], queryFn: fetchStudentClasses });
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [answerText, setAnswerText] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [joinCode, setJoinCode] = useState('');
  const [libraryNotice, setLibraryNotice] = useState('');

  const selectedClass = classes.data?.find((item) => item.id === selectedClassId) ?? classes.data?.[0] ?? null;
  const portal = useQuery({
    queryKey: ['student-class-portal', selectedClass?.id],
    queryFn: () => fetchStudentClassPortal(selectedClass!.id),
    enabled: !!selectedClass?.id,
    refetchInterval: (query) => hasProcessingAiReview(query.state.data as StudentClassPortal | undefined) ? 4000 : false,
  });

  useEffect(() => {
    const savedWrongNote = portal.data?.assignments.some((assignment) => assignment.submission?.aiReview?.savedWrongNote) ?? false;
    if (!savedWrongNote) return;
    void qc.invalidateQueries({ queryKey: ['wrong-notes'] });
    void qc.invalidateQueries({ queryKey: ['wn-stats'] });
  }, [portal.data, qc]);

  const submit = useMutation({
    mutationFn: ({ classId, assignmentId }: { classId: string; assignmentId: string }) => {
      const formData = new FormData();
      const text = answerText[assignmentId]?.trim();
      const file = files[assignmentId];
      if (text) formData.set('answerText', text);
      if (file) formData.set('file', file);
      return submitStudentAssignment(classId, assignmentId, formData);
    },
    onSuccess: async (result, variables) => {
      setAnswerText((current) => ({ ...current, [variables.assignmentId]: '' }));
      setFiles((current) => ({ ...current, [variables.assignmentId]: null }));
      setFileErrors((current) => ({ ...current, [variables.assignmentId]: '' }));
      setLibraryNotice(result.wrongNoteMessage ?? result.aiReview?.message ?? (result.savedWrongNote ? 'Wrong-note library updated from this submission.' : ''));
      await qc.invalidateQueries({ queryKey: ['student-class-portal', variables.classId] });
      await qc.invalidateQueries({ queryKey: ['student-classes'] });
      if (result.savedWrongNote) {
        await qc.invalidateQueries({ queryKey: ['wrong-notes'] });
        await qc.invalidateQueries({ queryKey: ['wn-stats'] });
      }
    },
  });

  const metrics = useMemo(() => {
    const rows = classes.data ?? [];
    return {
      classes: rows.length,
      assignments: rows.reduce((sum, item) => sum + item.assignmentCount, 0),
      pending: rows.reduce((sum, item) => sum + item.pendingAssignmentCount, 0),
    };
  }, [classes.data]);
  const selectedIdentity = selectedClass ? deriveClassIdentity(selectedClass) : null;

  const handleJoinCode = () => {
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) return;
    navigate(`/app/join-class/${trimmed}`);
  };

  const handleFileChange = (assignmentId: string, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setFiles((current) => ({ ...current, [assignmentId]: null }));
      setFileErrors((current) => ({ ...current, [assignmentId]: '' }));
      return;
    }

    const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
    const isAcceptedType =
      ACCEPTED_FILE_TYPES.has(file.type) ||
      (file.type === '' && ACCEPTED_FILE_EXTENSIONS.includes(extension));

    if (!isAcceptedType) {
      setFiles((current) => ({ ...current, [assignmentId]: null }));
      setFileErrors((current) => ({ ...current, [assignmentId]: 'Upload PDF, PNG, JPG, or WEBP only.' }));
      event.target.value = '';
      return;
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      setFiles((current) => ({ ...current, [assignmentId]: null }));
      setFileErrors((current) => ({ ...current, [assignmentId]: 'File must be 16 MB or smaller.' }));
      event.target.value = '';
      return;
    }

    setFiles((current) => ({ ...current, [assignmentId]: file }));
    setFileErrors((current) => ({ ...current, [assignmentId]: '' }));
  };

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<Users size={12} />} contextLabel="Classes" />
      <PageIntro title="Classes" />

      <section className="student-class-hub">
        <div className="student-class-hub__intro">
          <span className="student-class-hub__eyebrow">Student portal</span>
          <h2>{selectedIdentity?.className ?? 'Join your class workspace'}</h2>
          <p>
            {selectedIdentity
              ? `${selectedIdentity.subjectLabel} is currently on ${selectedIdentity.currentChapter}. Track homework, class updates, and submissions in one place.`
              : 'Enter your teacher’s code to join a class and start receiving homework and announcements.'}
          </p>
          <div className="student-class-hub__metrics">
            <MetricPanel label="Joined classes" value={`${metrics.classes}`} />
            <MetricPanel label="Live homework" value={`${metrics.assignments}`} />
            <MetricPanel label="Need to submit" value={`${metrics.pending}`} />
          </div>
        </div>
        <div className="student-class-hub__join">
          <SectionHeading meta="join" title="Join with code" />
          <div className="student-class-hub__join-row">
            <Input
              onChange={(event) => setJoinCode(event.target.value)}
              placeholder="Enter class code"
              style={{ textTransform: 'uppercase' }}
              value={joinCode}
            />
            <Button disabled={!joinCode.trim()} onClick={handleJoinCode} type="button">
              Join class
            </Button>
          </div>
          <div className="student-class-hub__join-note">Use the exact code shared by your teacher.</div>
        </div>
      </section>

      {!classes.isLoading && !(classes.data ?? []).length ? (
        <EmptyState title="No classes yet" description="Join a class with your teacher's code." />
      ) : null}

      {(classes.data ?? []).length ? (
        <div className="student-class-layout">
          <Card className="student-scroll-frame">
            <CardContent className="app-panel-stack">
              <SectionHeading meta="joined" title="Your classes" />
              <ScrollArea className="student-scroll-panel student-scroll-panel--classes" scrollbars="vertical">
                <div className="student-class-picker-grid">
                  {(classes.data ?? []).map((classRoom) => {
                    const identity = deriveClassIdentity(classRoom);
                    const isActive = classRoom.id === selectedClass?.id;

                    return (
                      <button
                        key={classRoom.id}
                        className={`student-class-picker ${isActive ? 'is-active' : ''}`}
                        onClick={() => setSelectedClassId(classRoom.id)}
                        type="button"
                      >
                        <div className="student-class-picker__head">
                          <div className="student-class-picker__copy">
                            <strong>{identity.className}</strong>
                            <span>{identity.subjectLabel}</span>
                          </div>
                          <Badge variant="chip">{classRoom.pendingAssignmentCount} pending</Badge>
                        </div>
                        <div className="student-class-picker__chapter"><MathText text={identity.currentChapter} /></div>
                        <div className="student-class-picker__progress">
                          <div className="student-class-picker__progress-head">
                            <span><MathText text={identity.currentTopic} /></span>
                            <span>{identity.chapterProgress ?? 0}%</span>
                          </div>
                          <Progress value={identity.chapterProgress ?? 0} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>

          <div className="app-me-main">
            {portal.data ? <StudentClassDetail
              data={portal.data}
              fileErrors={fileErrors}
              files={files}
              libraryNotice={libraryNotice}
              onFileChange={handleFileChange}
              onTextChange={(assignmentId, value) => setAnswerText((current) => ({ ...current, [assignmentId]: value }))}
              pendingAssignmentId={submit.isPending ? submit.variables?.assignmentId ?? null : null}
              submitAnswer={(assignmentId) => submit.mutate({ classId: portal.data.classRoom.id, assignmentId })}
              submitError={submit.isError ? backendMessage(submit.error) : ''}
              texts={answerText}
            /> : null}
          </div>

          <div className="app-me-side">
            <Card className="student-scroll-frame">
              <CardContent className="app-panel-stack">
                <SectionHeading meta="announcements" title="Updates" />
                {portal.data?.announcements.length ? (
                  <ScrollArea className="student-scroll-panel student-scroll-panel--updates" scrollbars="vertical">
                    <div className="student-update-list">
                      {portal.data.announcements.map((announcement) => (
                        <article className="student-update-card" key={announcement.id}>
                          <div className="student-update-card__head">
                            <strong><MathText text={announcement.title} /></strong>
                            {announcement.pinned ? <Badge variant="accent">Pinned</Badge> : null}
                          </div>
                          <div className="student-update-card__body"><MathText text={announcement.body} /></div>
                        </article>
                      ))}
                    </div>
                  </ScrollArea>
                ) : (
                  <div style={{ color: 'var(--stitch-text-soft)' }}>No announcements.</div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </AppScaffold>
  );
}

function StudentClassDetail({
  data,
  fileErrors,
  files,
  libraryNotice,
  onFileChange,
  onTextChange,
  pendingAssignmentId,
  submitAnswer,
  submitError,
  texts,
}: {
  data: StudentClassPortal;
  fileErrors: Record<string, string>;
  files: Record<string, File | null>;
  libraryNotice: string;
  onFileChange: (assignmentId: string, event: ChangeEvent<HTMLInputElement>) => void;
  onTextChange: (assignmentId: string, value: string) => void;
  pendingAssignmentId: string | null;
  submitAnswer: (assignmentId: string) => void;
  submitError: string;
  texts: Record<string, string>;
}) {
  const identity = deriveClassIdentity(data.classRoom);

  return (
    <Card className="student-class-workspace">
      <CardContent className="app-panel-stack">
        <div className="student-class-summary">
          <div className="student-class-summary__copy">
            <SectionHeading meta="published" title="Homework" />
            <strong>{identity.className}</strong>
            <div className="student-class-summary__meta">
              <span>{identity.subjectLabel}</span>
              <span><MathText text={identity.currentChapter} /></span>
              <span><MathText text={identity.currentTopic} /></span>
            </div>
          </div>
          <div className="student-class-summary__progress">
            <div className="student-class-summary__progress-head">
              <span>Chapter progress</span>
              <span>{identity.chapterProgress ?? 0}%</span>
            </div>
            <Progress value={identity.chapterProgress ?? 0} />
          </div>
        </div>
        {libraryNotice ? <div className="student-note-banner"><MathText text={libraryNotice} /></div> : null}
        {data.assignments.length ? (
          <div
            aria-label="Homework assignments"
            className="student-scroll-panel student-scroll-panel--assignments student-scroll-panel--native"
            role="region"
          >
            <div className="student-assignment-list">
              {data.assignments.map((assignment) => (
                <article className="student-assignment-card" key={assignment.id}>
                  <div className="student-assignment-card__head">
                    <div className="student-assignment-card__copy">
                      <strong><MathText text={assignment.title} /></strong>
                      <div className="student-assignment-card__meta">
                        <span>{assignment.totalMarks ? `${assignment.totalMarks} marks` : 'Homework'}</span>
                        {assignment.dueAt ? <span>{`Due ${new Date(assignment.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}</span> : null}
                      </div>
                    </div>
                    <Badge variant={assignment.submission?.status === 'GRADED' ? 'success' : assignment.submission?.status === 'SUBMITTED' ? 'secondary' : 'outline'}>
                      {assignment.submission?.status ?? 'PUBLISHED'}
                    </Badge>
                  </div>

                  <div className="student-assignment-card__body"><MathText text={assignment.instructions} /></div>

                  <div className="student-assignment-card__actions">
                    {assignment.fileUrl ? (
                      <button className="student-inline-link" type="button" onClick={() => openFileUrl(assignment.fileUrl)}>
                        <BookOpen size={14} /> Open worksheet
                      </button>
                    ) : null}
                    {assignment.submission?.answerCopies?.map((copy) => (
                      copy.fileUrl ? <button className="student-inline-link" key={copy.id} type="button" onClick={() => openFileUrl(copy.fileUrl)}>Open submission</button> : null
                    ))}
                    {assignment.submission?.marksScored != null ? <Badge variant="success">{assignment.submission.marksScored} / {assignment.submission.maxMarks ?? assignment.totalMarks ?? '—'}</Badge> : null}
                  </div>

                  <div className="student-assignment-card__composer">
                    <textarea
                      className="student-assignment-card__textarea"
                      value={texts[assignment.id] ?? ''}
                      onChange={(event) => onTextChange(assignment.id, event.target.value)}
                      placeholder="Answer note"
                    />
                    <div className="student-assignment-card__composer-row">
                      <label className="student-upload-row">
                        <span className="student-upload-chip"><FileUp size={14} /> Upload answer copy</span>
                        <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(event) => onFileChange(assignment.id, event)} />
                      </label>
                      {files[assignment.id] ? (
                        <Badge className="student-file-badge" variant="outline">{files[assignment.id]?.name}</Badge>
                      ) : null}
                      <Button
                        disabled={pendingAssignmentId === assignment.id || (!(texts[assignment.id]?.trim()) && !files[assignment.id]) || !!fileErrors[assignment.id]}
                        onClick={() => submitAnswer(assignment.id)}
                      >
                        {pendingAssignmentId === assignment.id ? 'Submitting...' : 'Submit'}
                        <ArrowRight size={14} />
                      </Button>
                    </div>
                    {assignment.submission?.teacherNote ? <div className="student-note-banner"><MathText text={assignment.submission.teacherNote} /></div> : null}
                    {assignment.submission?.aiReview ? (
                      <div className="student-note-banner">
                        <MathText text={assignment.submission.aiReview.message || aiReviewFallbackMessage(assignment.submission.aiReview.status)} />
                      </div>
                    ) : null}
                    {assignment.submission?.aiReview?.savedWrongNote ? (
                      <div className="student-note-banner">
                        <MathText text="Wrong-note library updated from this submission." />
                      </div>
                    ) : null}
                    {fileErrors[assignment.id] ? (
                      <div className="student-assignment-card__error">{fileErrors[assignment.id]}</div>
                    ) : null}
                    {submitError && pendingAssignmentId === null ? (
                      <div className="student-assignment-card__error">{submitError}</div>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ color: 'var(--stitch-text-soft)' }}>
            No published homework.
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function aiReviewFallbackMessage(status: NonNullable<NonNullable<StudentClassPortal['assignments'][number]['submission']>['aiReview']>['status']) {
  if (status === 'processing') return 'AI is reviewing your worksheet and submitted work.';
  if (status === 'done') return 'AI review complete.';
  if (status === 'failed') return 'AI review could not finish.';
  return 'AI review skipped.';
}
