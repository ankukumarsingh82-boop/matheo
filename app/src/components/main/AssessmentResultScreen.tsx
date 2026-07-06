import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchAssessmentResult } from '../../lib/mathHelper';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';

export function AssessmentResultScreen() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const resultQuery = useQuery({
    queryKey: ['assessment-result', sessionId],
    queryFn: () => fetchAssessmentResult(sessionId!),
    enabled: !!sessionId,
  });

  const data = resultQuery.data;
  const result = data?.result;

  const titleLabel = data?.assessmentType === 'CHAPTER_TEST' ? 'Chapter test result' : 'Weekly test result';

  return (
    <AppScaffold footer={<TabBar />}>
      <div className="stitch-page stitch-assessment-result">
        <header className="stitch-page-header">
          <Button onClick={() => navigate('/app/mocks')} size="sm" type="button" variant="ghost">
            <ArrowLeft size={16} />
            Back to tests
          </Button>
          <h1>{titleLabel}</h1>
          <p>{data?.title ?? 'Assessment summary'}</p>
        </header>

        {resultQuery.isLoading && <p>Loading results…</p>}

        {result && (
          <>
            <Card className="stitch-assessment-result__score">
              <CardHeader>
                <CardTitle>Score (first attempt)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="stitch-assessment-result__score-row">
                  <strong>{result.firstAttemptScore}/{result.maxScore}</strong>
                  <span>{result.accuracyPct}% accuracy</span>
                </div>
                <p className="stitch-assessment-result__meta">
                  Best with hints: {result.bestScore}/{result.maxScore} · Time: {Math.round(result.durationSec / 60)} min
                </p>
              </CardContent>
            </Card>

            {Object.keys(result.conceptScores ?? {}).length > 0 && (
              <Card>
                <CardHeader><CardTitle>Concept breakdown</CardTitle></CardHeader>
                <CardContent className="stitch-assessment-result__concepts">
                  {Object.entries(result.conceptScores).map(([code, pct]) => (
                    <div key={code} className="stitch-assessment-result__concept-row">
                      <span>{code.replace(/_/g, ' ')}</span>
                      <strong>{Math.round(pct * 100)}%</strong>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader><CardTitle>Question review</CardTitle></CardHeader>
              <CardContent className="stitch-assessment-result__breakdown">
                {(data?.breakdown ?? []).map((row) => (
                  <div key={row.questionIndex} className="stitch-assessment-result__row">
                    {row.isCorrect ? <CheckCircle2 color="#2E7D32" size={18} /> : <XCircle color="#C62828" size={18} />}
                    <span>Q{row.questionIndex + 1}</span>
                    <span>{row.questionType === 'MCQ' ? 'MCQ' : 'Descriptive'}</span>
                    {row.skipped && <span className="stitch-assessment-result__skipped">Skipped</span>}
                  </div>
                ))}
              </CardContent>
            </Card>

            {data?.assessmentType === 'WEEKLY_ADAPTIVE' && (
              <Button onClick={() => navigate('/app/report')} type="button" variant="outline">
                View weekly report
              </Button>
            )}
          </>
        )}
      </div>
    </AppScaffold>
  );
}
