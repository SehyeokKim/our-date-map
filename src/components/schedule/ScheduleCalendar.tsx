"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, X } from "lucide-react";
import { addDays, calendarDateStart, changeMonth, dateKey, MAX_SCHEDULE_MEMO_LENGTH, monthGrid, scheduleEnd, scheduleEventDays, SCHEDULE_ZONE } from "@/lib/schedule/dates";
import type { ScheduleCategory, ScheduleEvent, ScheduleRange } from "@/lib/schedule/dates";
import { requestWidgetRefresh, useWidgetRefreshOnOpen } from "@/lib/schedule/widget-client";
import { ScheduleAiDialog } from "./ScheduleAiDialog";
import { ScheduleCategoryPicker, ScheduleMenu, ScheduleScopeFilter, type ScheduleScope } from "./ScheduleMenu";
import { ScheduleMonthPicker } from "./ScheduleMonthPicker";
import { useScheduleRange } from "./useScheduleRange";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
const inputClass = "w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-plan";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-plan-strong px-3 py-2.5 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-45";
const dialogClass = "fixed inset-0 m-auto min-h-[min(31rem,60dvh)] max-h-[87dvh] w-[calc(100%-1.25rem)] max-w-xl rounded-3xl border border-line bg-surface p-5 text-ink shadow-xl backdrop:bg-black/45 sm:p-6";

type ScheduleProps = {
  userId: string;
  referenceTime: string;
  previewEvents?: ScheduleEvent[];
};

type SaveResult = { event?: ScheduleEvent; message?: string };

const initialManual = { title: "", memo: "" };
const subscribeToTimeZone = () => () => {};
const defaultTimeZone = () => SCHEDULE_ZONE;
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || SCHEDULE_ZONE;

export function ScheduleCalendar({ userId, referenceTime, previewEvents }: ScheduleProps) {
  const preview = previewEvents !== undefined;
  const [currentTime, setCurrentTime] = useState(referenceTime);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [scope, setScope] = useState<ScheduleScope>("all");
  const [manual, setManual] = useState(initialManual);
  const [manualRange, setManualRange] = useState<ScheduleRange | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [category, setCategory] = useState<ScheduleCategory>("personal");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loaded, setLoaded] = useState<{ month: string; events: ScheduleEvent[]; error?: string } | null>(null);
  const [demoEvents, setDemoEvents] = useState(previewEvents ?? []);
  const dayDialog = useRef<HTMLDialogElement>(null);
  const submission = useRef<{ key: string; id: string } | null>(null);
  const pending = useRef(false);
  const timeZone = useSyncExternalStore(subscribeToTimeZone, preview ? defaultTimeZone : browserTimeZone, defaultTimeZone);
  const today = dateKey(new Date(currentTime), timeZone);
  const selectedDay = activeDay ?? today;
  const month = selectedDay.slice(0, 7);
  const days = useMemo(() => monthGrid(month), [month]);
  const start = days[0];
  const end = addDays(days[days.length - 1], 1);

  const openRange = useCallback((range: ScheduleRange) => {
    setActiveDay(range.start);
    setManualRange(range);
    setManual(initialManual);
    setCategory("personal");
    setNotice(null);
    dayDialog.current?.showModal();
  }, []);
  const { gridRef, dragRange, ignoreClickUntil } = useScheduleRange(openRange);

  useWidgetRefreshOnOpen(preview ? undefined : userId);

  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ start, end });
    async function load() {
      try {
        const response = await fetch(`/api/schedule?${params}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message);
        if (!controller.signal.aborted) setLoaded({ month, events: payload.events });
      } catch (error) {
        if (!controller.signal.aborted) setLoaded({
          month, events: [], error: error instanceof Error ? error.message : "일정을 불러오지 못했어요.",
        });
      }
    }
    void load();
    return () => controller.abort();
  }, [end, month, preview, refreshVersion, start]);

  useEffect(() => {
    if (preview) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setCurrentTime(new Date().toISOString());
      setRefreshVersion((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [preview]);

  const byDay = useMemo(() => {
    const grouped = new Map<string, ScheduleEvent[]>();
    const events = preview ? demoEvents : loaded?.month === month ? loaded.events : [];
    for (const event of events) {
      if (scope !== "all" && scope !== event.category) continue;
      const { start: first, end: last } = scheduleEventDays(event, timeZone);
      for (const day of days) {
        if (day < first || day > last) continue;
        const group = grouped.get(day) ?? [];
        group.push(event);
        grouped.set(day, group);
      }
    }
    for (const group of grouped.values()) group.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    return grouped;
  }, [days, demoEvents, loaded, month, preview, scope, timeZone]);

  function openDay(day: string) {
    setActiveDay(day);
    setManualRange(null);
    setManual(initialManual);
    setCategory("personal");
    setNotice(null);
    dayDialog.current?.showModal();
  }

  function goToMonth(next: string) {
    setActiveDay(next === today.slice(0, 7) ? today : `${next}-01`);
  }

  function goToToday() {
    const now = new Date();
    setCurrentTime(now.toISOString());
    setActiveDay(dateKey(now, timeZone));
  }

  function showSavedEvents(events: ScheduleEvent[]) {
    if (!events.length) return;
    const firstDay = scheduleEventDays(events[0], timeZone).start;
    setActiveDay(firstDay);
    if (scope === "personal" && events.some((event) => event.category === "shared")) setScope("all");
    if (preview) {
      setDemoEvents((current) => [...current, ...events]);
      return;
    }
    const ids = new Set(events.map((event) => event.id));
    setLoaded((current) => current?.month === firstDay.slice(0, 7)
      ? { month: current.month, events: [...current.events.filter((event) => !ids.has(event.id)), ...events] }
      : current);
    setRefreshVersion((value) => value + 1);
    requestWidgetRefresh(userId, "save");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = { source: "manual", ...manual, date: manualRange?.start ?? selectedDay, endDate: manualRange?.end ?? selectedDay };

    pending.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const fingerprint = JSON.stringify({ ...form, category, timeZone });
      if (submission.current?.key !== fingerprint) submission.current = { key: fingerprint, id: crypto.randomUUID() };
      let result: SaveResult;
      if (preview) {
        const startsAt = calendarDateStart(form.date);
        const spansDays = form.endDate > form.date;
        const endsAt = spansDays ? scheduleEnd(form.endDate, "UTC") : null;
        if (!form.title.trim() || (spansDays && !endsAt)) throw new Error("일정 제목과 날짜를 확인해 주세요.");
        result = { event: {
          id: submission.current.id, owner_id: userId, title: form.title.trim(), starts_at: startsAt, ends_at: endsAt,
          all_day: true, memo: form.memo.trim() || null, category, shared_with_partner: true, location: null, reminder_minutes_before: null,
        } };
      } else {
        const response = await fetch("/api/schedule", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...form, requestId: submission.current.id, timeZone, category }),
        });
        result = await response.json();
        if (!response.ok) throw new Error(result.message || "일정을 저장하지 못했어요.");
      }
      if (!result.event) throw new Error("등록된 일정을 확인하지 못했어요.");
      const saved = result.event;
      const { start: savedDay, end: finalDay } = scheduleEventDays(saved, timeZone);
      showSavedEvents([saved]);
      setManual(initialManual);
      setManualRange(null);
      submission.current = null;
      setNotice({ message: `${savedDay}${finalDay !== savedDay ? ` ~ ${finalDay}` : ""} · ${saved.title} ${preview ? "미리보기에 추가했어요." : "등록했어요."}` });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "일정을 저장하지 못했어요.", error: true });
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const selectedEvents = byDay.get(selectedDay) ?? [];
  const loading = !preview && loaded?.month !== month;
  const loadError = loaded?.month === month ? loaded.error : null;
  const dayFormatter = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", month: "long", day: "numeric", weekday: "short" });
  const formatDay = (day: string) => dayFormatter.format(new Date(`${day}T00:00:00Z`));
  const multiDay = manualRange && manualRange.start !== manualRange.end;
  const dayHeading = multiDay ? `${formatDay(manualRange.start)} ~ ${formatDay(manualRange.end)}` : formatDay(selectedDay);
  const clock = new Intl.DateTimeFormat("ko-KR", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false });
  const noticeElement = notice && <p role={notice.error ? "alert" : "status"} className={`mt-3 break-words rounded-xl p-3 text-sm ${notice.error ? "bg-warn-tint text-warn" : "bg-surface-2 text-ink"}`}>{notice.message}</p>;
  const categoryPicker = <ScheduleCategoryPicker category={category} onChange={setCategory} disabled={saving} />;

  return (
    <main className="flex min-h-dvh flex-col bg-surface text-ink">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-3 pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:pt-6">
        <section aria-labelledby="calendar-title" className="flex flex-1 flex-col">
          <div className="mb-4 flex items-center justify-between gap-1 sm:gap-3">
            <div className="flex items-center sm:gap-2.5">
              <button type="button" className="p-2 hover:text-plan-strong" aria-label="이전 달" onClick={() => goToMonth(changeMonth(month, -1))}><ChevronLeft size={19} /></button>
              <ScheduleMonthPicker month={month} onSelectMonth={goToMonth} onToday={goToToday} />
              <button type="button" className="p-2 hover:text-plan-strong" aria-label="다음 달" onClick={() => goToMonth(changeMonth(month, 1))}><ChevronRight size={19} /></button>
              <ScheduleScopeFilter scope={scope} onScopeChange={setScope} />
            </div>
            <div className="flex gap-2">
              {!preview && <button type="button" aria-label="일정 새로고침" className="px-2 hover:text-plan-strong" onClick={() => setRefreshVersion((value) => value + 1)}><RefreshCw size={17} /></button>}
              <ScheduleMenu userId={userId} preview={preview} onAddWithAi={() => setChatOpen(true)} />
            </div>
          </div>
          <div className="flex flex-1 flex-col">
            <div className="grid grid-cols-7 text-center">
              {weekdays.map((weekday, index) => <span key={weekday} className={`py-2 text-xs font-semibold ${index === 0 ? "text-memory-strong" : "text-ink-muted"}`}>{weekday}</span>)}
            </div>
            <div ref={gridRef} className="grid flex-1 grid-cols-7 grid-rows-[repeat(6,minmax(4.875rem,1fr))] select-none [-webkit-touch-callout:none] sm:grid-rows-[repeat(6,minmax(6rem,1fr))]"
              aria-label="날짜 선택" onContextMenu={(event) => event.preventDefault()}>
              {days.map((day) => {
                const events = byDay.get(day) ?? [];
                const active = selectedDay === day;
                const inMonth = day.startsWith(month);
                const inRange = dragRange && day >= dragRange.start && day <= dragRange.end;
                return (
                  <button key={day} type="button" data-schedule-day={day} aria-label={`${day}${events.length ? ` 일정 ${events.length}개` : ""}`} aria-pressed={active || Boolean(inRange)}
                    aria-current={today === day ? "date" : undefined} aria-haspopup="dialog" onClick={(event) => {
                      if (event.detail === 0 || performance.now() >= ignoreClickUntil.current) openDay(day);
                    }}
                    className={`group flex min-w-0 flex-col items-stretch gap-0.5 px-0.5 py-1.5 text-left focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-plan sm:gap-1 sm:p-2 ${inMonth ? "" : "text-ink-subtle"}`}>
                    <span className={`mx-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold sm:mx-0 sm:text-sm ${today === day ? "bg-plan-strong text-surface" : active || inRange ? "bg-plan-tint text-plan-strong" : "group-hover:bg-surface-2"}`}>{Number(day.slice(8))}</span>
                    {events.slice(0, 2).map((item) => (
                      <span key={item.id} className={`truncate rounded px-0.5 py-0.5 text-[10px] leading-none sm:px-1.5 sm:text-xs sm:leading-tight ${item.category === "shared" ? "bg-memory-tint text-memory-strong" : "bg-plan-tint text-plan-strong"}`}>
                        {item.title}
                      </span>
                    ))}
                    {events.length > 2 && <span className="px-0.5 text-[10px] leading-none text-ink-muted sm:px-1.5">+{events.length - 2}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          {loading && <p role="status" className="pt-3 text-sm text-ink-muted">일정을 불러오는 중입니다.</p>}
          {loadError && <p role="alert" className="mt-3 rounded-xl bg-warn-tint p-3 text-sm text-warn">{loadError}</p>}
        </section>
      </div>
      <dialog ref={dayDialog} aria-labelledby="day-title" className={`${dialogClass} h-[min(34rem,70dvh)] overflow-hidden open:flex open:flex-col`}
        onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
          <h2 id="day-title" className="font-display text-lg">{dayHeading}</h2>
          <form method="dialog"><button aria-label="날짜 일정 닫기" disabled={saving} className="p-2 hover:text-plan-strong disabled:opacity-50"><X size={20} aria-hidden /></button></form>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {manualRange ? (
            <form onSubmit={(event) => void save(event)} className="space-y-4">
              <fieldset disabled={saving} className="min-w-0 space-y-4 disabled:opacity-65">
                <label className="block space-y-1 text-sm font-semibold">일정 이름<input required maxLength={100} className={inputClass} value={manual.title} onChange={(event) => setManual({ ...manual, title: event.target.value })} /></label>
                <label className="block space-y-1 text-sm font-semibold">일정 메모 <span className="font-normal text-ink-muted">(선택)</span>
                  <textarea rows={3} maxLength={MAX_SCHEDULE_MEMO_LENGTH} className={`${inputClass} resize-y`} value={manual.memo} onChange={(event) => setManual({ ...manual, memo: event.target.value })} />
                </label>
              </fieldset>
              {categoryPicker}
              <button type="submit" disabled={saving} className={`${primary} w-full`}>{saving ? "등록 중…" : "일정 저장"}</button>
            </form>
          ) : loading ? <p role="status" className="py-3 text-sm text-ink-muted">일정을 불러오는 중입니다.</p>
            : loadError ? <p role="alert" className="rounded-xl bg-warn-tint p-3 text-sm text-warn">{loadError}</p>
              : selectedEvents.length === 0 ? <p className="py-3 text-sm text-ink-muted">등록된 일정이 없어요.</p>
                : <ul className="divide-y divide-line">
                  {selectedEvents.map((item) => {
                    const { start: first, end: last } = scheduleEventDays(item, timeZone);
                    return (
                      <li key={item.id} className="flex items-start gap-3 py-2.5">
                        {!item.all_day && <span className="pt-0.5 text-sm font-semibold tabular-nums text-ink-muted">
                          {first === selectedDay ? <time dateTime={item.starts_at}>{clock.format(new Date(item.starts_at))}</time> : "계속"}
                        </span>}
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold">{item.title}</p>
                          {first !== last && <p className="mt-0.5 text-xs text-ink-muted">{formatDay(first)} ~ {formatDay(last)}</p>}
                          {item.memo && <p className="mt-0.5 break-words whitespace-pre-wrap text-xs text-ink-muted">{item.memo}</p>}
                          {item.location && <p className="mt-0.5 break-words text-xs text-ink-muted">{item.location}</p>}
                          {item.reminder_minutes_before !== null && <p className="mt-1 text-xs text-ink-muted">{item.reminder_minutes_before}분 전 알림 시간 저장됨</p>}
                        </div>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.category === "shared" ? "bg-memory-tint text-memory-strong" : "bg-plan-tint text-plan-strong"}`}>
                          {item.category === "shared" ? "공유 일정" : item.owner_id === userId ? "개인 일정" : "개인 일정 · 상대"}
                        </span>
                      </li>
                    );
                  })}
                </ul>}
          {noticeElement}
        </div>
        {!manualRange && (
          <footer className="shrink-0 pt-3">
            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 px-0.5 text-sm font-semibold text-plan-strong hover:underline focus-visible:outline-2 focus-visible:outline-plan"
              onClick={() => { setNotice(null); setManualRange({ start: selectedDay, end: selectedDay }); }}>
              <Plus size={16} aria-hidden /> 일정 추가
            </button>
          </footer>
        )}
      </dialog>
      {chatOpen && <ScheduleAiDialog preview={preview} timeZone={timeZone} onClose={() => setChatOpen(false)} onConfirmed={showSavedEvents} />}
    </main>
  );
}
