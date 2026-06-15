import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { MathHelperSolveResponse } from '../../../lib/mathHelper';
import MathText from '../../MathText';

type TutorChatPanelProps = {
  solveResult: MathHelperSolveResponse | null;
};

export function TutorChatPanel({ solveResult }: TutorChatPanelProps) {
  const nextPractice = solveResult?.nextPractice?.slice(0, 3) ?? [];
  const supportCues = solveResult
    ? [
        solveResult.personalizedLearning,
        solveResult.mistakeDiagnosis,
        solveResult.hints[0],
      ].filter((item): item is string => Boolean(item))
    : [];

  return (
    <Card className="app-solve-assist-card">
      <CardHeader>
        <CardTitle>{solveResult ? 'Solve brief' : 'What you get'}</CardTitle>
        <CardDescription>
          {solveResult ? 'Review the answer, confidence, and next practice cues.' : 'Paste a question or upload a file to get a chapter lens, checks, and recovery hints.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="app-panel-stack">
        {solveResult ? (
          <>
            <div className="app-inline-meta">
              <Badge variant="secondary">{`Class ${solveResult.detected.classLevel}`}</Badge>
              <Badge variant={solveResult.isStudentCorrect === false ? 'warning' : 'success'}>
                {solveResult.isStudentCorrect == null ? 'Answer ready' : solveResult.isStudentCorrect ? 'Correct' : 'Needs review'}
              </Badge>
              <Badge variant={solveResult.verification.isVerified ? 'success' : 'warning'}>
                {solveResult.verification.isVerified
                  ? `${Math.round(solveResult.verification.confidence * 100)}% verified`
                  : 'Manual check advised'}
              </Badge>
            </div>

            <div className="app-solve-result">
              <div className="app-solve-result__label">Final answer</div>
              <div className="app-solve-result__value"><MathText text={solveResult.answer} /></div>
            </div>

            {supportCues.length > 0 ? (
              <div className="app-support-list">
                {supportCues.map((item, index) => (
                  <div key={`${item}-${index}`} className="app-support-item">
                    <strong>{index === 0 ? 'Main cue' : index === 1 ? 'Watch-out' : 'Hint'}</strong>
                    <span><MathText text={item} /></span>
                  </div>
                ))}
              </div>
            ) : null}

            {nextPractice.length > 0 ? (
              <div className="app-panel-stack">
                <div className="app-section-heading">
                  <h3 className="app-section-heading__title">Next practice</h3>
                </div>
                <div className="app-inline-meta">
                  {nextPractice.map((item) => (
                    <Badge key={item} variant="chip">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="app-support-list">
            <div className="app-support-item">
              <strong>Chapter lens</strong>
              <span>See the chapter, topic, and concepts behind the question before you move on.</span>
            </div>
            <div className="app-support-item">
              <strong>Mistake diagnosis</strong>
              <span>Get a clean explanation of where the method or assumption broke down.</span>
            </div>
            <div className="app-support-item">
              <strong>Verified answer</strong>
              <span>Use the answer check and caution notes to confirm the final result before practice.</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
