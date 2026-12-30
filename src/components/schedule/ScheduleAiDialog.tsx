import { useEffect, useRef, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import type { ScheduleCategory, ScheduleEvent } from "@/lib/schedule/dates";
import { MAX_SCHEDULE_CHAT_LENGTH, type ScheduleAiDraft } from "@/types/schedule-ai";
import { ScheduleCategoryPicker } from "./ScheduleMenu";

const actionButton = "rounded-xl bg-plan-strong px-3 py-2 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-45";

export function ScheduleAiDialog({ preview, timeZone, onClose, onConfirmed }: {
  preview: boolean;
  timeZone: string;
  onClose: () => void;
  onConfirmed: (events: ScheduleEvent[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  const [category, setCategory] = useState<ScheduleCategory>("personal");
  const [draft, setDraft] = useState<ScheduleAiDraft | null>(null);
  const [pending, setPending] = useState<"preview" | "confirm" | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function send(action: "preview" | "confirm") {
    const submittedText = text.trim();
    if (preview || inFlight.current || (action === "preview" ? !submittedText : !draft)) return;
    inFlight.current = true;
    setPending(action);
    setMessage(null);
    if (action === "preview") {
      setSent(submittedText);
      setText("");
    }
    try {
      const response = await fetch("/api/schedule/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "preview" ? { action, text: submittedText, category, timeZone } : { action, draftId: draft?.id }),
      });
      const result: { draft?: ScheduleAiDraft; events?: ScheduleEvent[]; message?: string; clarification?: string } = await response.json();
      if (!response.ok) {
        if (response.status === 410) setDraft(null);
        throw new Error(result.message || "일정을 처리하지 못했어요.");
      }
      if (action === "preview") {
        if (result.draft?.events.length) setDraft(result.draft);
        else setMessage({ text: result.clarification || "날짜와 시간을 다시 확인해 주세요." });
      } else if (result.events?.length) {
        onConfirmed(result.events);
        setDraft(null);
        setSent("");
        setMessage({ text: `일정 ${result.events.length}개를 등록했어요.` });
      } else {
        throw new Error("등록된 일정을 확인하지 못했어요. 다시 시도해 주세요.");
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "일정을 처리하지 못했어요.", error: true });
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="schedule-ai-title" onClose={onClose}
      onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
      className="fixed inset-0 m-auto max-h-[min(34rem,78dvh)] w-[calc(100%-2rem)] max-w-sm overflow-hidden rounded-2xl border border-line bg-surface p-4 text-ink shadow-xl backdrop:bg-black/45 open:flex open:flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h2 id="schedule-ai-title" className="font-display text-lg">AI로 일정 등록</h2>
        <form method="dialog"><button aria-label="AI 일정 등록 닫기" disabled={pending !== null} className="p-2 hover:text-plan-strong disabled:opacity-50"><X size={18} aria-hidden /></button></form>
      </div>
      {(sent || draft || pending || message) && (
        <div className="min-h-0 space-y-2 overflow-y-auto pt-2 pb-3">
          {sent && <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-plan-tint px-3 py-2 text-sm break-words whitespace-pre-wrap text-plan-strong">{sent}</p>}
          {pending === "preview" && <p role="status" className="text-sm text-ink-muted">일정 내용을 확인하고 있어요.</p>}
          {draft && (
            <div className="rounded-xl bg-surface-2 px-3 py-2.5">
              <p className="text-sm font-semibold">이 일정이 맞나요?</p>
              <ul className="mt-1 divide-y divide-line" aria-label="등록할 일정">
                {draft.events.map((event, index) => (
                  <li key={`${draft.id}-${index}`} className="py-2 text-sm">
                    <p className="break-words font-semibold">{event.title}</p>
                    <time dateTime={`${event.date}T${event.time}`} className="text-ink-muted tabular-nums">{event.date} · {event.time}</time>
                    {event.location && <p className="break-words text-ink-muted">{event.location}</p>}
                    {event.reminderMinutesBefore !== null && <p className="text-xs text-ink-muted">알림 시간 {event.reminderMinutesBefore}분 전</p>}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-ink-muted">{draft.category === "shared" ? "공유 일정" : "개인 일정"}</p>
            </div>
          )}
          {message && <p role={message.error ? "alert" : "status"} className={`w-fit rounded-xl px-3 py-2 text-sm break-words whitespace-pre-wrap ${message.error ? "bg-warn-tint text-warn" : "bg-surface-2"}`}>{message.text}</p>}
          {message && sent && !draft && !pending && !text && (
            <button type="button" onClick={() => setText(sent)} className="px-2 text-xs font-semibold text-ink-muted hover:text-plan-strong">
              입력 수정
            </button>
          )}
        </div>
      )}
      {draft ? (
        <div className="flex shrink-0 justify-end gap-2 pt-1">
          <button type="button" disabled={pending !== null} onClick={() => { setText(sent); setDraft(null); setSent(""); setMessage(null); }}
            className="px-2 text-sm font-semibold text-ink-muted hover:text-plan-strong disabled:opacity-50">입력 수정</button>
          <button type="button" disabled={pending !== null} className={actionButton} onClick={() => void send("confirm")}>
            {pending === "confirm" ? "등록 중…" : `${draft.events.length}개 등록`}
          </button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void send("preview"); }} className="mt-1 shrink-0">
          <ScheduleCategoryPicker category={category} onChange={setCategory} disabled={pending !== null} />
          <div className="mt-1.5 flex items-end gap-2">
            <label className="sr-only" htmlFor="schedule-chat">일정 문장</label>
            <textarea id="schedule-chat" rows={2} maxLength={MAX_SCHEDULE_CHAT_LENGTH} value={text} disabled={pending !== null} onChange={(event) => setText(event.target.value)}
              className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2 text-base leading-snug focus-visible:outline-2 focus-visible:outline-plan" />
            <button type="submit" aria-label="메시지 보내기" disabled={pending !== null || preview || !text.trim()} className={`${actionButton} flex size-10 shrink-0 items-center justify-center p-0`}>
              <ArrowUp size={18} aria-hidden />
            </button>
          </div>
          {preview && <p className="mt-2 text-xs text-ink-muted">AI 등록은 로그인한 일정 화면에서 사용할 수 있어요.</p>}
        </form>
      )}
    </dialog>
  );
}
