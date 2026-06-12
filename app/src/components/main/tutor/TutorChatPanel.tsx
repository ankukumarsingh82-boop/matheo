import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { askTutorAboutSolution, type MathHelperSolveResponse } from '../../../lib/mathHelper';
import MathText from '../../MathText';

type TutorChatPanelProps = {
  question: string;
  solveResult: MathHelperSolveResponse | null;
};

type ChatMessage = {
  role: 'student' | 'tutor';
  text: string;
};

export function TutorChatPanel({ question, solveResult }: TutorChatPanelProps) {
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextPractice = solveResult?.nextPractice?.slice(0, 3) ?? [];
  const supportCues = solveResult
    ? [
        solveResult.personalizedLearning,
        solveResult.mistakeDiagnosis,
        solveResult.hints[0],
      ].filter((item): item is string => Boolean(item))
    : [];

  async function askTutor() {
    const trimmed = message.trim();
    if (!trimmed || !solveResult || busy) return;
    setBusy(true);
    setError(null);
    setMessage('');
    setMessages((current) => [...current, { role: 'student', text: trimmed }]);
    try {
      const response = await askTutorAboutSolution({
        message: trimmed,
        question,
        solveResult,
        sessionId,
      });
      setSessionId(response.sessionId ?? sessionId);
      setMessages((current) => [...current, { role: 'tutor', text: response.text || 'I could not generate a tutor response.' }]);
    } catch (err) {
      const data = (err as { response?: { data?: any } })?.response?.data;
      const nextError = data?.error?.message ?? data?.message ?? (err as Error)?.message;
      setError(typeof nextError === 'string' ? nextError : 'TutorBot is unavailable right now.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="app-solve-assist-card">
      <CardHeader>
        <CardTitle>{solveResult ? 'Ask TutorBot' : 'What you get'}</CardTitle>
        <CardDescription>
          {solveResult ? 'Ask follow-up doubts using the verified solution as context.' : 'Paste a question or upload a file to get a chapter lens, checks, and recovery hints.'}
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
              <div className="app-solve-result__value">{solveResult.answer}</div>
            </div>

            {supportCues.length > 0 ? (
              <div className="app-support-list">
                {supportCues.map((item, index) => (
                  <div key={`${item}-${index}`} className="app-support-item">
                    <strong>{index === 0 ? 'Main cue' : index === 1 ? 'Watch-out' : 'Hint'}</strong>
                    <span>{item}</span>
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

            {messages.length > 0 ? (
              <div className="app-support-list">
                {messages.map((item, index) => (
                  <div key={`${item.role}-${index}-${item.text}`} className="app-support-item">
                    <strong>{item.role === 'student' ? 'You' : 'TutorBot'}</strong>
                    <span><MathText mode="llm-math" text={item.text} /></span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="app-panel-stack">
              <textarea
                className="stitch-solver-composer__textarea"
                disabled={busy}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault();
                    askTutor();
                  }
                }}
                placeholder="Ask why a step works, request a hint, or ask for a simpler explanation..."
                rows={4}
                value={message}
              />
              <button
                className="stitch-primary-button"
                disabled={!message.trim() || !solveResult || busy}
                onClick={askTutor}
                type="button"
              >
                {busy ? 'Asking...' : 'Ask TutorBot'}
              </button>
              {error ? <div className="stitch-inline-error">{error}</div> : null}
            </div>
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
