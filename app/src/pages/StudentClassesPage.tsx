import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, useMemo, useState } from 'react';
import { BookOpen, FileUp, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AppScaffold, AppTopBar, EmptyState, MetricPanel, PageIntro, SectionHeading } from '../components/main/AppScaffold';
import { TabBar } from '../components/main/TabBar';
import {
  fetchStudentClassPortal,
  fetchStudentClasses,
  submitStudentAssignment,
  type StudentClassPortal,
} from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

const MAX_UPLOAD_SIZE_BYTES = 16 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const ACCEPTED_FILE_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

export default function StudentClassesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const classes = useQuery({ queryKey: ['student-classes'], queryFn: fetchStudentClasses });
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [answerText, setAnswerText] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [joinCode, setJoinCode] = useState('');

  const selectedClass = classes.data?.find((item) => item.id === selectedClassId) ?? classes.data?.[0] ?? null;
  const portal = useQuery({
    queryKey: ['student-class-portal', selectedClass?.id],
    queryFn: () => fetchStudentClassPortal(selectedClass!.id),
    enabled: !!selectedClass?.id,
  });

  const submit = useMutation({
    mutationFn: ({ classId, assignmentId }: { classId: string; assignmentId: string }) => {
      const formData = new FormData();
      const text = answerText[assignmentId]?.trim();
      const file = files[assignmentId];
      if (text) formData.set('answerText', text);
      if (file) formData.set('file', file);
      return submitStudentAssignment(classId, assignmentId, formData);
    },
    onSuccess: async (_result, variables) => {
      setAnswerText((current) => ({ ...current, [variables.assignmentId]: '' }));
      setFiles((current) => ({ ...current, [variables.assignmentId]: null }));
      setFileErrors((current) => ({ ...current, [variables.assignmentId]: '' }));
      await qc.invalidateQueries({ queryKey: ['student-class-portal', variables.classId] });
      await qc.invalidateQueries({ queryKey: ['student-classes'] });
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

      <div className="app-grid-2">
        <MetricPanel label="Joined classes" value={`${metrics.classes}`} />
        <MetricPanel label="Live homework" value={`${metrics.assignments}`} />
        <MetricPanel label="Need to submit" value={`${metrics.pending}`} />
      </div>

      <Card>
        <CardContent className="app-panel-stack">
          <SectionHeading meta="join" title="Join with code" />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Input
              onChange={(event) => setJoinCode(event.target.value)}
              placeholder="Enter class code"
              style={{ flex: '1 1 220px', textTransform: 'uppercase' }}
              value={joinCode}
            />
            <Button disabled={!joinCode.trim()} onClick={handleJoinCode} type="button">
              Join class
            </Button>
          </div>
        </CardContent>
      </Card>

      {!classes.isLoading && !(classes.data ?? []).length ? (
        <EmptyState title="No classes yet" description="Join a class with your teacher's code." />
      ) : null}

      {(classes.data ?? []).length ? (
        <div className="app-me-shell">
          <div className="app-me-main">
            <Card>
              <CardContent className="app-panel-stack">
                <SectionHeading meta="joined" title="Your classes" />
                <ScrollArea className="teacher-scroll-panel teacher-scroll-panel--list">
                  <div style={{ display: 'grid', gap: 12 }}>
                    {(classes.data ?? []).map((classRoom) => {
                      const identity = deriveClassIdentity(classRoom);
                      const isActive = classRoom.id === selectedClass?.id;

                      return (
                        <button
                          key={classRoom.id}
                          onClick={() => setSelectedClassId(classRoom.id)}
                          type="button"
                          style={{
                            display: 'grid',
                            gap: 10,
                            border: isActive ? '2px solid var(--stitch-accent)' : '1px solid var(--stitch-border)',
                            borderRadius: 20,
                            padding: 16,
                            background: 'var(--stitch-surface)',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ display: 'block', fontSize: 18, minWidth: 0 }}>{identity.className}</strong>
                              <div style={{ color: 'var(--stitch-text-soft)' }}>{identity.subjectLabel}</div>
                            </div>
                            <Badge variant="chip">{classRoom.pendingAssignmentCount} pending</Badge>
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <Badge variant="outline">{identity.currentChapter}</Badge>
                            <Badge variant="outline">{classRoom.teacher.name}</Badge>
                          </div>
                          <div style={{ display: 'grid', gap: 8 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, color: 'var(--stitch-text-soft)', fontSize: 13 }}>
                              <span style={{ minWidth: 0 }}>{identity.currentTopic}</span>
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

            {portal.data ? <StudentClassDetail
              data={portal.data}
              fileErrors={fileErrors}
              files={files}
              onFileChange={handleFileChange}
              onTextChange={(assignmentId, value) => setAnswerText((current) => ({ ...current, [assignmentId]: value }))}
              pendingAssignmentId={submit.isPending ? submit.variables?.assignmentId ?? null : null}
              submitAnswer={(assignmentId) => submit.mutate({ classId: portal.data.classRoom.id, assignmentId })}
              submitError={submit.isError ? 'Submission failed. Try again.' : ''}
              texts={answerText}
            /> : null}
          </div>

          <div className="app-me-side">
            <Card>
              <CardContent className="app-panel-stack">
                <SectionHeading meta="announcements" title="Updates" />
                {portal.data?.announcements.length ? (
                  <ScrollArea className="teacher-scroll-panel teacher-scroll-panel--list">
                    <div style={{ display: 'grid', gap: 10 }}>
                      {portal.data.announcements.map((announcement) => (
                        <div key={announcement.id} style={{ border: '1px solid var(--stitch-border)', borderRadius: 18, padding: 14, background: 'var(--stitch-surface)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'start' }}>
                            <strong style={{ minWidth: 0 }}>{announcement.title}</strong>
                            {announcement.pinned ? <Badge variant="accent">Pinned</Badge> : null}
                          </div>
                          <div style={{ color: 'var(--stitch-text-soft)', marginTop: 8 }}>{announcement.body}</div>
                        </div>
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
  onFileChange: (assignmentId: string, event: ChangeEvent<HTMLInputElement>) => void;
  onTextChange: (assignmentId: string, value: string) => void;
  pendingAssignmentId: string | null;
  submitAnswer: (assignmentId: string) => void;
  submitError: string;
  texts: Record<string, string>;
}) {
  return (
    <Card>
      <CardContent className="app-panel-stack">
        <SectionHeading meta="published" title="Homework" />
        {data.assignments.length ? (
          <ScrollArea className="teacher-scroll-panel teacher-scroll-panel--list">
            <div style={{ display: 'grid', gap: 12 }}>
              {data.assignments.map((assignment) => (
                <div key={assignment.id} style={{ border: '1px solid var(--stitch-border)', borderRadius: 18, padding: 16, background: 'var(--stitch-surface)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', minWidth: 0 }}>{assignment.title}</strong>
                      <div style={{ color: 'var(--stitch-text-soft)', marginTop: 6 }}>
                        {assignment.totalMarks ? `${assignment.totalMarks} marks` : 'Homework'}
                        {assignment.dueAt ? ` · Due ${new Date(assignment.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                      </div>
                    </div>
                    <Badge variant={assignment.submission?.status === 'GRADED' ? 'success' : assignment.submission?.status === 'SUBMITTED' ? 'secondary' : 'outline'}>
                      {assignment.submission?.status ?? 'PUBLISHED'}
                    </Badge>
                  </div>

                  <div style={{ color: 'var(--stitch-text-soft)', marginTop: 12, whiteSpace: 'pre-wrap' }}>{assignment.instructions}</div>

                  {assignment.fileUrl ? (
                    <div style={{ marginTop: 12 }}>
                      <a className="teacher-action-chip" href={assignment.fileUrl} target="_blank" rel="noreferrer">
                        <BookOpen size={14} /> Open worksheet
                      </a>
                    </div>
                  ) : null}

                  <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
                    <textarea
                      value={texts[assignment.id] ?? ''}
                      onChange={(event) => onTextChange(assignment.id, event.target.value)}
                      placeholder="Answer note"
                      style={{
                        width: '100%',
                        minHeight: 84,
                        boxSizing: 'border-box',
                        borderRadius: 16,
                        border: '1px solid var(--stitch-border)',
                        background: 'var(--stitch-surface-muted)',
                        padding: 12,
                        font: 'inherit',
                      }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span className="teacher-action-chip"><FileUp size={14} /> Upload answer copy</span>
                      <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(event) => onFileChange(assignment.id, event)} />
                      {files[assignment.id] ? (
                        <Badge
                          style={{
                            display: 'inline-flex',
                            maxWidth: 'min(100%, 280px)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          variant="outline"
                        >
                          {files[assignment.id]?.name}
                        </Badge>
                      ) : null}
                    </label>
                    {fileErrors[assignment.id] ? (
                      <div style={{ color: 'var(--stitch-danger)', fontSize: 13 }}>{fileErrors[assignment.id]}</div>
                    ) : null}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Button
                        disabled={pendingAssignmentId === assignment.id || (!(texts[assignment.id]?.trim()) && !files[assignment.id]) || !!fileErrors[assignment.id]}
                        onClick={() => submitAnswer(assignment.id)}
                      >
                        {pendingAssignmentId === assignment.id ? 'Submitting...' : 'Submit'}
                      </Button>
                      {assignment.submission?.answerCopies?.map((copy) => (
                        copy.fileUrl ? <a className="teacher-action-chip" href={copy.fileUrl} key={copy.id} rel="noreferrer" target="_blank">Open submission</a> : null
                      ))}
                      {assignment.submission?.teacherNote ? <Badge variant="secondary">{assignment.submission.teacherNote}</Badge> : null}
                      {assignment.submission?.marksScored != null ? <Badge variant="success">{assignment.submission.marksScored} / {assignment.submission.maxMarks ?? assignment.totalMarks ?? '—'}</Badge> : null}
                    </div>
                    {submitError && pendingAssignmentId === null ? (
                      <div style={{ color: 'var(--stitch-danger)', fontSize: 13 }}>{submitError}</div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        ) : (
          <div style={{ color: 'var(--stitch-text-soft)' }}>
            No published homework.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
