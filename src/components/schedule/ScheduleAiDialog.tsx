import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUp, X } from "lucide-react";
import type { ScheduleCategory, ScheduleEvent } from "@/lib/schedule/dates";
import { MAX_SCHEDULE_CHAT_LENGTH, MAX_SCHEDULE_CHAT_MESSAGES, type ScheduleAiChatMessage, type ScheduleAiDraft } from "@/types/schedule-ai";
import { ScheduleCategoryPicker } from "./ScheduleMenu";

const actionButton = "rounded-xl bg-plan-strong px-3 py-2 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-45";

export function ScheduleAiDialog({ preview, timeZone, onClose, onConfirmed }: {
  preview: boolean;
  timeZone: string;
  onClose: () => void;
  onConfirmed: (events: ScheduleEvent[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);
  const [text, setText] = useState("");
  const [messages, setMessages] = useState<ScheduleAiChatMessage[]>([]);
  const [contextStart, setContextStart] = useState(0);
  const [category, setCategory] = useState<ScheduleCategory>("personal");
  const [draft, setDraft] = useState<ScheduleAiDraft | null>(null);
  const [pending, setPending] = useState<"preview" | "confirm" | null>(null);
  const [error, setError] = useState<{ text: string; retryText?: string } | null>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages, draft, pending, error]);

  async function send(action: "preview" | "confirm") {
    const submittedText = text.trim();
    if (preview || inFlight.current || (action === "preview" ? !submittedText : !draft)) return;
    inFlight.current = true;
    setPending(action);
    setError(null);
    const history = error?.retryText ? messages.slice(0, -1) : messages;
    const nextMessages: ScheduleAiChatMessage[] = action === "preview" ? [...history, { role: "user", text: submittedText }] : history;
    if (action === "preview") {
      setMessages(nextMessages);
      setText("");
    }
    try {
      const response = await fetch("/api/schedule/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "preview" ? {
          action, messages: nextMessages.slice(Math.max(contextStart, nextMessages.length - MAX_SCHEDULE_CHAT_MESSAGES)),
          category, timeZone, draftId: draft?.id,
        } : { action, draftId: draft?.id }),
      });
      const result: {
        draft?: ScheduleAiDraft; events?: ScheduleEvent[]; message?: string; reply?: string;
        clarification?: string; keepDraft?: boolean; reset?: boolean;
      } = await response.json();
      if (!response.ok) {
        if (response.status === 410) setDraft(null);
        throw new Error(result.message || "일정을 처리하지 못했어요.");
      }
      if (result.events?.length) {
        onConfirmed(result.events);
        setDraft(null);
        setMessages([...nextMessages, { role: "assistant", text: draft?.savedReply || result.reply || `일정 ${result.events.length}개를 등록했어요.` }]);
        setContextStart(nextMessages.length + 1);
      } else if (action === "confirm") {
        throw new Error("등록된 일정을 확인하지 못했어요. 다시 시도해 주세요.");
      } else {
        const reply = result.reply || result.clarification;
        if (!reply && !result.draft) throw new Error("AI 답변을 받지 못했어요. 다시 시도해 주세요.");
        const updatedMessages = reply ? [...nextMessages, { role: "assistant" as const, text: reply }] : nextMessages;
        setMessages(updatedMessages);
        setDraft(result.draft ?? (result.keepDraft ? draft : null));
        if (result.reset) setContextStart(updatedMessages.length);
      }
    } catch (cause) {
      setError({
        text: cause instanceof Error ? cause.message : "일정을 처리하지 못했어요.",
        retryText: action === "preview" ? submittedText : undefined,
      });
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  function editFailedMessage() {
    if (!error?.retryText) return;
    setText(error.retryText);
    setMessages(messages.slice(0, -1));
    setError(null);
    composer.current?.focus();
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey ||
        event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;

    event.preventDefault();
    const input = event.currentTarget;
    if (!event.altKey) {
      if (!event.repeat) input.form?.requestSubmit();
      return;
    }

    const { selectionStart, selectionEnd, value } = input;
    if (input.readOnly || value.length - (selectionEnd - selectionStart) >= MAX_SCHEDULE_CHAT_LENGTH) return;
    input.setRangeText("\n", selectionStart, selectionEnd, "end");
    setText(input.value);
  }

  return (
    <dialog ref={dialog} aria-labelledby="schedule-ai-title" onClose={onClose}
      onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
      className="fixed inset-0 m-auto max-h-[min(34rem,78dvh)] w-[calc(100%-2rem)] max-w-sm overflow-hidden rounded-2xl border border-line bg-surface p-4 text-ink shadow-xl backdrop:bg-black/45 open:flex open:flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h2 id="schedule-ai-title" className="font-display text-lg">AI로 일정 등록</h2>
        <form method="dialog"><button aria-label="AI 일정 등록 닫기" disabled={pending !== null} className="p-2 hover:text-plan-strong disabled:opacity-50"><X size={18} aria-hidden /></button></form>
      </div>
      {(messages.length > 0 || draft || pending || error) && (
        <div ref={transcript} role="log" aria-label="일정 대화" className="min-h-0 space-y-2 overflow-y-auto pt-2 pb-3">
          {messages.map(({ role, text: messageText }, index) => (
            <p key={index} className={`w-fit max-w-[90%] rounded-xl px-3 py-2 text-sm break-words whitespace-pre-wrap ${role === "user" ? "ml-auto bg-plan-tint text-plan-strong" : "bg-surface-2"}`}>
              <span className="sr-only">{role === "user" ? "나: " : "AI: "}</span>{messageText}
            </p>
          ))}
          {draft && (
            <div className="rounded-xl bg-surface-2 px-3 py-2.5">
              <ul className="mt-1 divide-y divide-line" aria-label="등록할 일정">
                {draft.events.map((event, index) => (
                  <li key={`${draft.id}-${index}`} className="py-2 text-sm">
                    <p className="break-words font-semibold">{event.title}</p>
                    <time dateTime={event.date} className="text-ink-muted tabular-nums">{event.date}</time>
                    {event.memo && <p className="mt-0.5 break-words whitespace-pre-wrap text-ink-muted">{event.memo}</p>}
                  </li>
                ))}
              </ul>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="shrink-0 text-xs text-ink-muted">{draft.category === "shared" ? "공유 일정" : "개인 일정"}</span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={pending !== null} onClick={() => { setDraft(null); composer.current?.focus(); }}
                    className="text-xs font-semibold text-ink-muted hover:text-plan-strong disabled:opacity-50">입력 수정</button>
                  <button type="button" disabled={pending !== null || !!error?.retryText} className={actionButton} onClick={() => void send("confirm")}>
                    {pending === "confirm" ? "등록 중…" : `${draft.events.length}개 등록`}
                  </button>
                </div>
              </div>
            </div>
          )}
          {pending === "preview" && <p role="status" className="text-sm text-ink-muted">답변을 작성하고 있어요.</p>}
          {error && <p role="alert" className="w-fit rounded-xl bg-warn-tint px-3 py-2 text-sm break-words text-warn">{error.text}</p>}
          {error?.retryText && !text && (
            <button type="button" onClick={editFailedMessage} className="px-2 text-xs font-semibold text-ink-muted hover:text-plan-strong">
              입력 수정
            </button>
          )}
        </div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); void send("preview"); }} className="mt-1 shrink-0">
        {!draft && (
          <ScheduleCategoryPicker category={category} onChange={setCategory} disabled={pending !== null} />
        )}
        <div className="mt-1.5 flex items-end gap-2">
          <label className="sr-only" htmlFor="schedule-chat">일정 문장</label>
          <textarea ref={composer} id="schedule-chat" rows={2} maxLength={MAX_SCHEDULE_CHAT_LENGTH} value={text} readOnly={pending !== null}
            onChange={(event) => setText(event.target.value)} onKeyDown={handleComposerKeyDown}
            className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2 text-base leading-snug focus-visible:outline-2 focus-visible:outline-plan" />
          <button type="submit" aria-label="메시지 보내기" disabled={pending !== null || preview || !text.trim()} className={`${actionButton} flex size-10 shrink-0 items-center justify-center p-0`}>
            <ArrowUp size={18} aria-hidden />
          </button>
        </div>
        {preview && <p className="mt-2 text-xs text-ink-muted">AI 등록은 로그인한 일정 화면에서 사용할 수 있어요.</p>}
      </form>
    </dialog>
  );
}
