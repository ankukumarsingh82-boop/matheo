import { useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { askTutorAboutSolution, type MathHelperSolveResponse } from '../../../lib/mathHelper';
import TutorMarkdown from '../../TutorMarkdown';

type TutorChatPanelProps = {
  question: string;
  sessionKey: number;
  solveResult: MathHelperSolveResponse | null;
};

type ChatMessage = {
  role: 'student' | 'tutor';
  text: string;
};

export function TutorChatPanel({ question, sessionKey, solveResult }: TutorChatPanelProps) {
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessage('');
    setMessages([]);
    setSessionId(null);
    setBusy(false);
    setError(null);
  }, [sessionKey]);

  useEffect(() => {
    if (!messages.length) return;

    window.requestAnimationFrame(() => {
      threadEndRef.current?.scrollIntoView({
        block: 'end',
        behavior: 'smooth',
      });
    });
  }, [messages, busy]);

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

      setMessages((current) => [
        ...current,
        {
          role: 'tutor',
          text: response.text || 'I could not generate a tutor response.',
        },
      ]);
    } catch (err) {
      const data = (err as { response?: { data?: any } })?.response?.data;
      const nextError = data?.error?.message ?? data?.message ?? (err as Error)?.message;

      setError(typeof nextError === 'string' ? nextError : 'TutorBot is unavailable right now.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="app-solve-assist-card app-tutor-panel">
      <CardHeader className="app-tutor-panel__header">
        <CardTitle>{solveResult ? 'Ask TutorBot' : 'What you get'}</CardTitle>

        {solveResult ? (
          <div className="app-tutor-summary" role="status">
            <span>{`Class ${solveResult.detected.classLevel}`}</span>
            <span>
              {solveResult.isStudentCorrect == null
                ? 'Answer ready'
                : solveResult.isStudentCorrect
                  ? 'Correct'
                  : 'Needs review'}
            </span>
            <span>
              {solveResult.verification.isVerified
                ? `${Math.round(solveResult.verification.confidence * 100)}% verified`
                : 'Manual check advised'}
            </span>
            <span>Ask about any step, request a simpler hint, or check where the answer went wrong.</span>
          </div>
        ) : (
          <CardDescription>
            Paste a question or upload a file to get a chapter lens, checks, and recovery hints.
          </CardDescription>
        )}
      </CardHeader>

      <CardContent className="app-panel-stack app-tutor-panel__content">
        {solveResult ? (
          <>
            <div className="app-tutor-thread-wrap">
              <ScrollArea className="app-tutor-thread">
                <div className="app-tutor-thread__list">
                  {messages.length > 0 ? (
                    messages.map((item, index) => (
                      <div
                        key={`${item.role}-${index}-${item.text}`}
                        className={
                          item.role === 'student'
                            ? 'app-tutor-message app-tutor-message--student'
                            : 'app-tutor-message'
                        }
                      >
                        <div className="app-tutor-message__role">
                          {item.role === 'student' ? 'You' : 'TutorBot'}
                        </div>

                        <div className="app-tutor-message__body">
                          <TutorMarkdown text={item.text} />
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="app-tutor-empty">
                      Type a follow-up below to ask TutorBot about the solution.
                    </div>
                  )}

                  <div ref={threadEndRef} />
                </div>
              </ScrollArea>
            </div>

            <div className="app-panel-stack app-tutor-composer">
              <textarea
                className="stitch-solver-composer__textarea app-tutor-composer__textarea"
                disabled={busy}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault();
                    askTutor();
                  }
                }}
                placeholder="Ask why a step works, request a hint, or ask for a simpler explanation..."
                rows={3}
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
          <div className="app-tutor-preview">
            <div className="app-tutor-preview__item">
              <strong>Chapter lens</strong>
              <span>See the chapter, topic, and concepts behind the question before you move on.</span>
            </div>

            <div className="app-tutor-preview__item">
              <strong>Mistake diagnosis</strong>
              <span>Get a clean explanation of where the method or assumption broke down.</span>
            </div>

            <div className="app-tutor-preview__item">
              <strong>Verified answer</strong>
              <span>Use the answer check and caution notes to confirm the final result before practice.</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
