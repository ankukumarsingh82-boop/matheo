import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import StudentGradingReport from '../../student/StudentGradingReport';
import { FullTextBlock, ReviewShell } from './ReviewShell';
import { useAuthBlobUrl } from './useAuthBlobUrl';

type SubmissionDetail = {
  id: string;
  status: string;
  gradingStatus: string;
  gradingProgress: unknown;
  marksScored: number | null;
  maxMarks: number | null;
  submittedAt: string | null;
  gradedAt: string | null;
  student: { id: string; name: string | null; email: string };
  assignment: {
    id: string;
    title: string;
    classRoom: {
      id: string;
      name: string;
      teacher: { id: string; name: string | null; email: string } | null;
    };
    worksheet: { id: string; title: string } | null;
  };
  answerCopies: Array<{
    id: string;
    kind: string;
    fileName: string | null;
    mimeType: string | null;
    fileProxyPath: string;
  }>;
  artifacts: {
    ocr: { captured: boolean; text: string | null; capturedAt: string | null };
    cleanedOcr: { captured: boolean; text: string | null; capturedAt: string | null };
    slicer: {
      captured: boolean;
      slices: Record<string, string>;
      sliceHints: string | null;
      capturedAt: string | null;
    };
    extract: {
      captured: boolean;
      items: Array<{
        questionNumber: string;
        questionLabel?: string;
        studentWork?: string | null;
        studentAnswer?: string | null;
        hasStudentWork?: boolean;
        confidence?: number | null;
      }>;
      telemetry: {
        extractionPath?: string;
        sliceCoverage?: number;
        groundingFailures?: number;
      } | null;
      capturedAt: string | null;
    };
    mapping: {
      captured: boolean;
      items: Array<{
        questionNumber: string;
        matchedBy: string | null;
        extractionConfidence?: number | null;
        hasStudentWork: boolean;
        noAttempt: boolean;
        studentWork?: string | null;
        studentAnswer?: string | null;
        ocrSliceText?: string | null;
      }>;
      capturedAt: string | null;
    };
    markingPrompts: {
      captured: boolean;
      items: Array<{ questionNumber: string; prompt: string }>;
      capturedAt: string | null;
      reason?: string | null;
    };
  };
  studentReport: unknown;
};

type Tab =
  | 'files'
  | 'ocr'
  | 'cleaned'
  | 'slicer'
  | 'extract'
  | 'mapping'
  | 'prompts'
  | 'report';

function AuthFilePreview({ path, label }: { path: string; label: string }) {
  const { url, error } = useAuthBlobUrl(path);
  if (error) return <p className="admin-review__muted">{label}: {error}</p>;
  if (!url) return <p className="admin-review__muted">Loading {label}…</p>;
  return <iframe className="admin-review__frame" title={label} src={url} />;
}

function NotCaptured({ message }: { message: string }) {
  return <p className="admin-review__muted">{message}</p>;
}

export function AdminReviewSubmissionScreen() {
  const { submissionId = '' } = useParams();
  const [tab, setTab] = useState<Tab>('files');
  const [showRawJson, setShowRawJson] = useState(false);

  const query = useQuery({
    queryKey: ['admin-review-submission', submissionId],
    queryFn: () => get<SubmissionDetail>(`/admin/review/submissions/${submissionId}`),
    enabled: Boolean(submissionId),
    refetchInterval: (q) => {
      const status = q.state.data?.gradingStatus;
      return status === 'QUEUED' || status === 'PROCESSING' ? 3000 : false;
    },
  });

  const data = query.data;
  const worksheetId = data?.assignment.worksheet?.id;
  const teacherId = data?.assignment.classRoom.teacher?.id;

  return (
    <ReviewShell
      crumbs={[
        { label: 'Pilot review', to: '/app/admin/review' },
        teacherId
          ? {
              label: data?.assignment.classRoom.teacher?.name ?? 'Teacher to be assigned',
              to: `/app/admin/review/teachers/${teacherId}/classes`,
            }
          : { label: 'Teacher' },
        data
          ? {
              label: data.assignment.classRoom.name,
              to: `/app/admin/review/classes/${data.assignment.classRoom.id}/worksheets`,
            }
          : { label: 'Class' },
        worksheetId
          ? {
              label: data?.assignment.worksheet?.title ?? 'Worksheet',
              to: `/app/admin/review/worksheets/${worksheetId}/students`,
            }
          : { label: 'Students' },
        { label: data?.student.name ?? 'Submission' },
      ]}
      title={data?.student.name ?? 'Submission detail'}
    >
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load submission.</p> : null}
      {data ? (
        <>
          <p className="admin-review__meta">
            {data.student.email} · {data.gradingStatus} / {data.status}
            {data.marksScored != null && data.maxMarks != null
              ? ` · ${data.marksScored}/${data.maxMarks}`
              : ''}
          </p>

          <div className="admin-review__tabs">
            {(
              [
                ['files', 'Original files'],
                ['ocr', 'Raw OCR'],
                ['cleaned', 'Cleaned OCR'],
                ['slicer', 'Slicer'],
                ['extract', 'Extract'],
                ['mapping', 'Mapping'],
                ['prompts', 'Marking prompts'],
                ['report', 'Student report'],
              ] as Array<[Tab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`admin-review__tab${tab === id ? ' admin-review__tab--active' : ''}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'files' ? (
            data.answerCopies.length ? (
              data.answerCopies.map((copy) => (
                <section key={copy.id} className="admin-review__block">
                  <h2 className="admin-review__block-title">
                    {copy.fileName ?? copy.id} ({copy.kind})
                  </h2>
                  <AuthFilePreview path={copy.fileProxyPath} label={copy.fileName ?? 'answer'} />
                </section>
              ))
            ) : (
              <NotCaptured message="No answer files." />
            )
          ) : null}

          {tab === 'ocr' ? (
            data.artifacts.ocr.captured && data.artifacts.ocr.text ? (
              <FullTextBlock
                label={`Full-sheet raw OCR${data.artifacts.ocr.capturedAt ? ` · ${data.artifacts.ocr.capturedAt}` : ''}`}
                text={data.artifacts.ocr.text}
              />
            ) : (
              <NotCaptured message="OCR not captured (pre-deploy grading or OCR stage did not complete)." />
            )
          ) : null}

          {tab === 'cleaned' ? (
            data.artifacts.cleanedOcr.captured && data.artifacts.cleanedOcr.text ? (
              <FullTextBlock
                label={`Cleaned OCR for extraction${data.artifacts.cleanedOcr.capturedAt ? ` · ${data.artifacts.cleanedOcr.capturedAt}` : ''}`}
                text={data.artifacts.cleanedOcr.text}
              />
            ) : (
              <NotCaptured message="Cleaned OCR not captured (pre-deploy grading or extract stage did not complete)." />
            )
          ) : null}

          {tab === 'slicer' ? (
            data.artifacts.slicer.captured ? (
              <div>
                {data.artifacts.slicer.sliceHints ? (
                  <FullTextBlock
                    label={`Slice hints${data.artifacts.slicer.capturedAt ? ` · ${data.artifacts.slicer.capturedAt}` : ''}`}
                    text={data.artifacts.slicer.sliceHints}
                  />
                ) : null}
                {Object.keys(data.artifacts.slicer.slices).length ? (
                  Object.entries(data.artifacts.slicer.slices)
                    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
                    .map(([questionNumber, text]) => (
                      <FullTextBlock
                        key={questionNumber}
                        label={`Slice · Q${questionNumber}`}
                        text={text || '(empty)'}
                      />
                    ))
                ) : (
                  <NotCaptured message="No per-question slices captured." />
                )}
              </div>
            ) : (
              <NotCaptured message="Slicer output not captured (pre-deploy grading or extract stage did not complete)." />
            )
          ) : null}

          {tab === 'extract' ? (
            data.artifacts.extract.captured ? (
              <div>
                {data.artifacts.extract.telemetry ? (
                  <FullTextBlock
                    label={`Extract telemetry${data.artifacts.extract.capturedAt ? ` · ${data.artifacts.extract.capturedAt}` : ''}`}
                    text={JSON.stringify(data.artifacts.extract.telemetry, null, 2)}
                  />
                ) : null}
                {data.artifacts.extract.items.map((item) => (
                  <FullTextBlock
                    key={item.questionNumber}
                    label={`Extract · Q${item.questionNumber}${item.questionLabel ? ` (${item.questionLabel})` : ''}${item.confidence != null ? ` · conf ${item.confidence}` : ''}`}
                    text={[
                      `hasStudentWork: ${item.hasStudentWork ?? false}`,
                      '',
                      '--- studentWork ---',
                      item.studentWork?.trim() || '(none)',
                      '',
                      '--- studentAnswer ---',
                      item.studentAnswer?.trim() || '(none)',
                    ].join('\n')}
                  />
                ))}
              </div>
            ) : (
              <NotCaptured message="Extract items not captured (pre-deploy grading or extract stage did not complete)." />
            )
          ) : null}

          {tab === 'mapping' ? (
            data.artifacts.mapping.captured ? (
              <div>
                {data.artifacts.mapping.items.map((item) => (
                  <FullTextBlock
                    key={item.questionNumber}
                    label={`Mapping · Q${item.questionNumber} · matchedBy=${item.matchedBy ?? 'null'}${item.extractionConfidence != null ? ` · conf ${item.extractionConfidence}` : ''}`}
                    text={[
                      `hasStudentWork: ${item.hasStudentWork}`,
                      `noAttempt: ${item.noAttempt}`,
                      '',
                      '--- studentWork ---',
                      item.studentWork?.trim() || '(none)',
                      '',
                      '--- studentAnswer ---',
                      item.studentAnswer?.trim() || '(none)',
                      '',
                      '--- ocrSliceText ---',
                      item.ocrSliceText?.trim() || '(none)',
                    ].join('\n')}
                  />
                ))}
              </div>
            ) : (
              <NotCaptured message="Question mapping not captured (pre-deploy grading or mark stage did not reach mapping)." />
            )
          ) : null}

          {tab === 'prompts' ? (
            data.artifacts.markingPrompts.captured ? (
              data.artifacts.markingPrompts.items.map((item) => (
                <FullTextBlock
                  key={item.questionNumber}
                  label={`Marking prompt · Q${item.questionNumber}`}
                  text={item.prompt}
                />
              ))
            ) : (
              <NotCaptured
                message={
                  data.artifacts.markingPrompts.reason === 'corrector_omitted_rendered_prompt'
                    ? 'Marking prompts not captured — OCR was saved but the corrector did not return renderedPrompt. Restart the corrector service and re-submit / re-grade this sheet.'
                    : 'Marking prompts not captured (pre-deploy grading or mark stage did not complete).'
                }
              />
            )
          ) : null}

          {tab === 'report' ? (
            <div>
              {data.studentReport &&
              typeof data.studentReport === 'object' &&
              data.studentReport !== null &&
              'items' in (data.studentReport as object) ? (
                <StudentGradingReport
                  report={data.studentReport as Parameters<typeof StudentGradingReport>[0]['report']}
                  showStudentAnswer="always"
                />
              ) : (
                <NotCaptured message="No student report yet." />
              )}
              <button
                type="button"
                className="admin-review__tab"
                style={{ marginTop: 12 }}
                onClick={() => setShowRawJson((v) => !v)}
              >
                {showRawJson ? 'Hide raw JSON' : 'Show raw studentReport JSON'}
              </button>
              {showRawJson ? (
                <FullTextBlock
                  label="studentReport (full JSON)"
                  text={JSON.stringify(data.studentReport, null, 2)}
                />
              ) : null}
              {data.gradingProgress ? (
                <details>
                  <summary>gradingProgress</summary>
                  <pre className="admin-review__pre">
                    {JSON.stringify(data.gradingProgress, null, 2)}
                  </pre>
                </details>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </ReviewShell>
  );
}
