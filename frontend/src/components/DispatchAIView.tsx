import { useState } from "react";
import { ArrowUp, Bot, LoaderCircle, MessageSquareText } from "lucide-react";
import { askDispatchAgent } from "../lib/api";
import { Panel } from "./ui";

type Exchange = { question: string; answer: string };

const quickPrompts = [
  "Which vehicles need immediate range intervention?",
  "Summarize current fleet range loss by cause.",
  "Which nearby hubs can support at-risk vehicles?",
];

export function DispatchAIView() {
  const [question, setQuestion] = useState("");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendQuestion = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || pending) return;
    setQuestion("");
    setError(null);
    setPending(true);
    try {
      const answer = await askDispatchAgent(trimmed);
      setExchanges((current) => [...current, { question: trimmed, answer }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Dispatch AI could not be reached.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="view-content dispatch-layout">
      <Panel title="Dispatch AI" eyebrow="CONDENSE AGENT" className="dispatch-panel">
        <div className="chat-transcript" aria-live="polite">
          {exchanges.length === 0 && !pending ? (
            <div className="dispatch-welcome">
              <span className="dispatch-orb"><Bot size={23} /></span>
              <h3>Operational intelligence, on demand.</h3>
              <p>Ask Dispatch AI about live fleet risk, range performance, or charging recommendations.</p>
            </div>
          ) : (
            <div className="exchange-list">
              {exchanges.map((exchange, index) => (
                <article className="exchange" key={`${exchange.question}-${index}`}>
                  <div className="question-bubble"><span>You</span><p>{exchange.question}</p></div>
                  <div className="answer-bubble"><span><Bot size={14} /> Dispatch AI</span><p>{exchange.answer}</p></div>
                </article>
              ))}
              {pending && <div className="pending-answer"><LoaderCircle size={16} /><span>Thinking through live fleet data…</span></div>}
            </div>
          )}
        </div>
        {error && <p className="dispatch-error" role="alert">{error}</p>}
        <div className="quick-prompts">
          <span><MessageSquareText size={14} /> Quick prompts</span>
          {quickPrompts.map((prompt) => (
            <button type="button" key={prompt} onClick={() => void sendQuestion(prompt)} disabled={pending}>{prompt}</button>
          ))}
        </div>
        <form className="dispatch-composer" onSubmit={(event) => {
          event.preventDefault();
          void sendQuestion(question);
        }}>
          <MessageSquareText size={17} />
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about your live fleet…"
            aria-label="Ask Dispatch AI"
            disabled={pending}
          />
          <button type="submit" disabled={pending || !question.trim()} aria-label="Send question"><ArrowUp size={17} /></button>
        </form>
        <p className="dispatch-footnote">Responses are generated from live Condense fleet context.</p>
      </Panel>
      <Panel title="What Dispatch AI can help with" eyebrow="CAPABILITIES" className="dispatch-guide">
        <div className="capability-list">
          <div><span className="capability-index">01</span><span><strong>Range intervention</strong><small>Identify route deficits and vehicles needing attention.</small></span></div>
          <div><span className="capability-index">02</span><span><strong>Charging guidance</strong><small>Review recommended hubs and charging availability.</small></span></div>
          <div><span className="capability-index">03</span><span><strong>Fleet performance</strong><small>Explore live range loss by load, weather, terrain, and thermal factors.</small></span></div>
        </div>
      </Panel>
    </div>
  );
}
