import { useEffect, useRef, useState } from "react";
import { Bot, MessageCircle, Send, Square, Trash2, X } from "lucide-react";
import { useLocation } from "react-router";
import type { FormEvent } from "react";
import { ACTIVE_PROFILE_STORAGE_KEY, DEFAULT_PROFILE_ID } from "../../api/client";
import { sendChatMessage, type ChatMessage } from "../../api/chat";
import "./GlobalChat.css";

export function GlobalChat() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({});
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const profileId = new URLSearchParams(location.search).get("profile") || window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY) || DEFAULT_PROFILE_ID;
  const messages = threads[profileId] ?? [];
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => { threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight }); }, [messages, open]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { abort.current?.abort(); abort.current = null; inFlight.current = false; setPending(false); setError(""); }, [profileId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || inFlight.current) return;
    const next: ChatMessage[] = [...messages, { role: "user", content }];
    setThreads((prev) => ({ ...prev, [profileId]: next }));
    setDraft("");
    setError("");
    inFlight.current = true;
    setPending(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const reply = await sendChatMessage(next.slice(-20), profileId, controller.signal);
      if (!controller.signal.aborted) {
        setThreads((prev) => ({ ...prev, [profileId]: [...(prev[profileId] ?? next), { role: "assistant", content: reply }] }));
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The assistant is unavailable.");
    } finally {
      if (abort.current === controller) { abort.current = null; inFlight.current = false; setPending(false); }
    }
  }

  return (
    <aside className={"global-chat" + (open ? " global-chat-open" : "")} aria-label="AI assistant">
      {!open ? (
        <button className="global-chat-toggle" type="button" onClick={() => setOpen(true)} aria-label="Open AI assistant">
          <MessageCircle size={22} aria-hidden="true" /> <span>Ask AI</span>
        </button>
      ) : (
        <div className="global-chat-panel">
          <header className="global-chat-header">
            <Bot size={21} aria-hidden="true" />
            <div><strong>AI assistant</strong><small>Only your chat messages are sent. Personal details are filtered.</small></div>
            <button type="button" title="New chat" aria-label="Clear conversation" disabled={pending} onClick={() => { setThreads((prev) => ({ ...prev, [profileId]: [] })); setError(""); }}><Trash2 size={17} /></button>
            <button type="button" title="Close chat" aria-label="Close assistant" onClick={() => setOpen(false)}><X size={19} /></button>
          </header>
          <div className="global-chat-history" ref={threadRef} role="log" aria-live="polite">
            {messages.length === 0 && <p className="global-chat-intro">Ask about job applications, interviews, or résumés. No page or profile information is shared automatically.</p>}
            {messages.map((message, index) => <div className={"global-chat-message global-chat-" + message.role} key={index}>{message.content}</div>)}
            {pending && <p className="global-chat-wait">Thinking…</p>}
          </div>
          {error && <p className="global-chat-error" role="alert">{error}</p>}
          <form onSubmit={(event) => void submit(event)} className="global-chat-form">
            <label htmlFor="global-chat-input" className="global-chat-label">Message the assistant</label>
            <textarea id="global-chat-input" value={draft} maxLength={4000} rows={2} placeholder="Ask a question…" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
            {pending ? <button type="button" onClick={() => { abort.current?.abort(); abort.current = null; inFlight.current = false; setPending(false); }} title="Cancel request" aria-label="Cancel reply"><Square size={18}/></button> : <button type="submit" disabled={!draft.trim()} title="Send" aria-label="Send message"><Send size={18}/></button>}
          </form>
        </div>
      )}
    </aside>
  );
}
