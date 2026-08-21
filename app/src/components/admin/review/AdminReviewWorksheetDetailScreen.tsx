import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import DiagramSvg from '../../worksheet/DiagramSvg';
import MathText from '../../MathText';
import { FullTextBlock, ReviewShell } from './ReviewShell';
import { useAuthBlobUrl } from './useAuthBlobUrl';
import AuthBlobImage from '../../AuthBlobImage';

type WorksheetDetail = {
  id: string;
  title: string;
  mode: string | null;
  sourceKind: string;
  status: string;
  classRoom: {
    id: string;
    name: string;
    teacher: { id: string; name: string | null; email: string } | null;
  };
  hasUpload: boolean;
  questionPaperOcr: { text?: string; confidence?: number } | null;
  extractionError: string | null;
  sections: Array<Record<string, unknown>>;
  questions: Array<{
    id: string;
    position: number;
    kind: string;
    prompt: string;
    marks: number | null;
    options: unknown;
    metadata: Record<string, unknown> | null;
  }>;
  fileProxyPath: string | null;
  pdfProxyPath: string;
};

type Tab = 'paper' | 'ocr' | 'questions';

function ocrText(value: WorksheetDetail['questionPaperOcr']): string {
  if (!value) return '';
  if (typeof value === 'object' && typeof value.text === 'string') return value.text;
  return JSON.stringify(value, null, 2);
}

export function AdminReviewWorksheetDetailScreen() {
  const { worksheetId = '' } = useParams();
  const [tab, setTab] = useState<Tab>('questions');
  const query = useQuery({
    queryKey: ['admin-review-worksheet', worksheetId],
    queryFn: () => get<WorksheetDetail>(`/admin/review/worksheets/${worksheetId}`),
    enabled: Boolean(worksheetId),
  });

  const paperPath = useMemo(() => {
    if (!query.data) return null;
    if (query.data.hasUpload && query.data.fileProxyPath) return query.data.fileProxyPath;
    return query.data.pdfProxyPath;
  }, [query.data]);

  const paper = useAuthBlobUrl(tab === 'paper' ? paperPath : null);

  const data = query.data;
  const teacherId = data?.classRoom.teacher?.id;

  return (
    <ReviewShell
      crumbs={[
        { label: 'Pilot review', to: '/app/admin/review' },
        teacherId
          ? {
              label: data?.classRoom.teacher?.name ?? 'Teacher to be assigned',
              to: `/app/admin/review/teachers/${teacherId}/classes`,
            }
          : { label: 'Teacher' },
        data
          ? { label: data.classRoom.name, to: `/app/admin/review/classes/${data.classRoom.id}/worksheets` }
          : { label: 'Class' },
        { label: data?.title ?? 'Worksheet' },
      ]}
      title={data?.title ?? 'Worksheet'}
    >
      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load worksheet.</p> : null}
      {data ? (
        <>
          <p className="admin-review__meta">
            {data.mode ?? data.sourceKind} · {data.status} ·{' '}
            <Link to={`/app/admin/review/worksheets/${data.id}/students`}>Student list</Link>
          </p>
          {data.extractionError ? (
            <p className="admin-review__chip admin-review__chip--err">{data.extractionError}</p>
          ) : null}

          <div className="admin-review__tabs">
            {(['paper', 'ocr', 'questions'] as Tab[]).map((id) => (
              <button
                key={id}
                type="button"
                className={`admin-review__tab${tab === id ? ' admin-review__tab--active' : ''}`}
                onClick={() => setTab(id)}
              >
                {id === 'paper' ? 'Paper' : id === 'ocr' ? 'OCR' : 'Parsed questions'}
              </button>
            ))}
          </div>

          {tab === 'paper' ? (
            paper.error ? (
              <p className="admin-review__muted">{paper.error}</p>
            ) : paper.url ? (
              <iframe className="admin-review__frame" title="Worksheet paper" src={paper.url} />
            ) : (
              <p className="admin-review__muted">Loading paper…</p>
            )
          ) : null}

          {tab === 'ocr' ? (
            data.questionPaperOcr ? (
              <FullTextBlock label="Question paper OCR (full)" text={ocrText(data.questionPaperOcr)} />
            ) : (
              <p className="admin-review__muted">No OCR on this worksheet (quick-generate has none).</p>
            )
          ) : null}

          {tab === 'questions' ? (
            <div>
              {data.sections.length ? (
                <FullTextBlock
                  label="Sections metadata"
                  text={JSON.stringify(data.sections, null, 2)}
                />
              ) : null}
              {data.questions.map((q, index) => {
                const meta = (q.metadata ?? {}) as Record<string, unknown>;
                const diagrams = Array.isArray(meta.diagrams) ? meta.diagrams : [];
                const diagramSvg = typeof meta.diagramSvg === 'string' ? meta.diagramSvg : null;
                const diagramText = typeof meta.diagramText === 'string' ? meta.diagramText : null;
                const diagramTextStatus =
                  typeof meta.diagramTextStatus === 'string' ? meta.diagramTextStatus : null;
                const diagramImageUrls = Array.isArray(meta.diagramImageUrls)
                  ? meta.diagramImageUrls.map(String).filter(Boolean)
                  : [];
                const options = Array.isArray(q.options) ? q.options : null;
                return (
                  <article key={q.id} className="admin-review__question">
                    <h3>
                      Q{index + 1}
                      {q.marks != null ? ` · ${q.marks} marks` : ''} · {q.kind}
                    </h3>
                    <div>
                      <MathText text={q.prompt} />
                    </div>
                    {options ? (
                      <ul>
                        {options.map((opt, i) => (
                          <li key={i}>
                            <MathText text={typeof opt === 'string' ? opt : JSON.stringify(opt)} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {diagramImageUrls.length ? (
                      <div className="admin-review__diagrams">
                        {diagramImageUrls.map((url, i) => (
                          <AuthBlobImage
                            alt={`Q${index + 1} figure ${i + 1}`}
                            className="admin-review__diagram-image"
                            key={`${url}-${i}`}
                            src={url}
                          />
                        ))}
                      </div>
                    ) : null}
                    {diagramText ? (
                      <p className="admin-review__meta">
                        Publish caption{diagramTextStatus ? ` (${diagramTextStatus})` : ''}:{' '}
                        {diagramText}
                      </p>
                    ) : diagramTextStatus ? (
                      <p className="admin-review__meta">Caption status: {diagramTextStatus}</p>
                    ) : null}
                    {diagramSvg ? (
                      <div className="admin-review__diagram">
                        <DiagramSvg svg={diagramSvg} />
                      </div>
                    ) : null}
                    {diagrams.map((raw, i) => {
                      const d = (raw ?? {}) as Record<string, unknown>;
                      const partUrl =
                        typeof d.diagramImageUrl === 'string' ? d.diagramImageUrl : null;
                      return (
                        <div key={i} className="admin-review__diagram">
                          {typeof d.label === 'string' ? <p>{d.label}</p> : null}
                          {partUrl ? (
                            <AuthBlobImage
                              alt={typeof d.label === 'string' ? d.label : `Figure ${i + 1}`}
                              className="admin-review__diagram-image"
                              src={partUrl}
                            />
                          ) : null}
                          {typeof d.diagramText === 'string' && d.diagramText.trim() ? (
                            <p className="admin-review__meta">Caption: {d.diagramText}</p>
                          ) : null}
                          {typeof d.diagramSvg === 'string' ? (
                            <DiagramSvg svg={d.diagramSvg} />
                          ) : null}
                        </div>
                      );
                    })}
                    <details>
                      <summary>Question metadata (full JSON)</summary>
                      <pre className="admin-review__pre">{JSON.stringify(meta, null, 2)}</pre>
                    </details>
                  </article>
                );
              })}
            </div>
          ) : null}
        </>
      ) : null}
    </ReviewShell>
  );
}
