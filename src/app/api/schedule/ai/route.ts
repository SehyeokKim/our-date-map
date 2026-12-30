import { createClient } from "@/lib/supabase/server";
import { extractScheduleBatch, writeScheduleReply, type ExtractedBatch } from "@/lib/schedule/ai";
import { readExplicitSchedule } from "@/lib/schedule/ai-dates";
import { dateKey, isDateKey, isTimeZone, localStart, type ScheduleCategory } from "@/lib/schedule/dates";
import { isSameOrigin, scheduleJson } from "@/lib/schedule/http";
import { isReminderOffset, isScheduleId, plainScheduleText, readScheduleJson, scheduleDatabaseError } from "@/lib/schedule/validation";
import {
  MAX_SCHEDULE_AI_EVENTS, MAX_SCHEDULE_CHAT_LENGTH, MAX_SCHEDULE_CHAT_MESSAGES, MAX_SCHEDULE_CHAT_REPLY_LENGTH,
  type ScheduleAiCandidate, type ScheduleAiChatMessage,
} from "@/types/schedule-ai";

const maxChatRequestBytes = MAX_SCHEDULE_CHAT_MESSAGES * (MAX_SCHEDULE_CHAT_LENGTH * 4 + 64) + 1024;

function readChatMessages(value: unknown): ScheduleAiChatMessage[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_SCHEDULE_CHAT_MESSAGES) return null;
  const messages: ScheduleAiChatMessage[] = [];
  for (const item of value) {
    const { role, text } = item ?? {};
    if (role !== "user" && role !== "assistant") return null;
    const limit = role === "user" ? MAX_SCHEDULE_CHAT_LENGTH : MAX_SCHEDULE_CHAT_REPLY_LENGTH;
    if (typeof text !== "string" || text.length > limit) return null;
    const normalized = plainScheduleText(text.replace(/\s+/gu, " "), limit);
    if (!normalized) return null;
    messages.push({ role, text: normalized });
  }
  return messages.at(-1)?.role === "user" ? messages : null;
}

function readEventQuotes(value: unknown, messages: ScheduleAiChatMessage[]) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_SCHEDULE_AI_EVENTS) return null;
  const quotes: string[] = [];
  for (const item of value) {
    const { messageIndex, quote } = item ?? {};
    if (!Number.isInteger(messageIndex)) return null;
    const message = messages[messageIndex];
    const source = plainScheduleText(quote, MAX_SCHEDULE_CHAT_LENGTH);
    if (message?.role !== "user" || !source || !message.text.includes(source)) return null;
    quotes.push(source);
  }
  return quotes;
}

function isChatConfirmation(text: string) {
  const compact = text.replace(/[\s,.!~]+/gu, "");
  const remainder = compact.replace(/^(?:네|예|응|넵|맞아(?:요)?|좋아(?:요)?|확인했어요)/u, "");
  const command = remainder.replace(/^(?:그대로|이대로)/u, "").replace(/^(?:일정을?|캘린더에)/u, "");
  return (!!compact && !remainder) ||
    /^(?:(?:등록|저장|확정)(?:해(?:줘(?:요)?|주세요)?)?|넣어(?:줘(?:요)?|주세요))$/u.test(command);
}

function reviewBatch(batch: ExtractedBatch, messages: ScheduleAiChatMessage[], referenceDay: string, timeZone: string, category: ScheduleCategory) {
  if (!batch.events.length || batch.events.length > MAX_SCHEDULE_AI_EVENTS) {
    return { issues: [`한 번에 검토할 수 있는 일정은 1개부터 ${MAX_SCHEDULE_AI_EVENTS}개까지`] };
  }

  const events: ScheduleAiCandidate[] = [];
  const entries: { title: string; starts_at: string; time_zone: string; category: ScheduleCategory; location: string | null; reminder_minutes_before: number | null }[] = [];
  const issues: string[] = [];
  let previousDate: string | undefined;
  for (const [index, item] of batch.events.entries()) {
    const quotes = readEventQuotes(item.sources, messages);
    if (!quotes) {
      issues.push(`${index + 1}번째 일정의 날짜, 시간, 이름이 사용자가 입력한 내용과 일치하는지 확인 필요`);
      continue;
    }

    const period = quotes.at(-1)?.match(/^(오전|오후)(?:에|요|예요|에요|입니다)?[.!]?$/u)?.[1];
    const explicit = readExplicitSchedule(quotes.join(" "), referenceDay, previousDate,
      period === "오전" || period === "오후" ? period : undefined);
    const date = explicit.date ?? item.date;
    const time = explicit.time ?? item.time;
    const title = plainScheduleText(item.title, 100);
    const location = item.location == null || item.location === "" ? null : plainScheduleText(item.location, 160);
    const reminder = item.reminderMinutesBefore ?? null;
    const hasTitle = title && quotes.some((quote) => quote.includes(title));
    const label = hasTitle ? `‘${title}’` : `${index + 1}번째 일정`;

    if (explicit.multiple) issues.push(`${label}에 여러 날짜나 시간이 있어 어느 한 쌍을 쓸지 확인 필요`);
    else if (explicit.invalidDate || !isDateKey(date)) {
      issues.push(`${label}의 날짜가 없거나 유효하지 않음`);
    } else if (explicit.invalidTime || explicit.ambiguousTime || typeof time !== "string") {
      issues.push(`${label}의 시작 시간이 없거나 모호함. 오전·오후 또는 24시간제 확인 필요`);
    } else if (!hasTitle) {
      issues.push(`${label}의 이름을 사용자가 직접 알려줘야 함`);
    } else if ((item.location && (!location || !quotes.some((quote) => quote.includes(location)))) || !isReminderOffset(reminder)) {
      issues.push(`${label}의 장소 또는 알림 시간 확인 필요`);
    } else {
      const startsAt = localStart(date, time, timeZone);
      if (!startsAt) {
        issues.push(`${label}의 시간을 선택한 시간대에서 정확히 정할 수 없음`);
        continue;
      }
      events.push({ title, date, time, location, reminderMinutesBefore: reminder });
      entries.push({ title, starts_at: startsAt, time_zone: timeZone, category, location, reminder_minutes_before: reminder });
      previousDate = date;
    }
  }
  return issues.length ? { issues } : { events, entries };
}

async function confirmDraft(supabase: Awaited<ReturnType<typeof createClient>>, draftId: string, apiKey: string | undefined) {
  const { data, error } = await supabase.rpc("confirm_schedule_ai_draft", { p_draft_id: draftId });
  if (error) return scheduleJson({ message: scheduleDatabaseError }, 503);
  if (!Array.isArray(data) || !data.length) return scheduleJson({ message: "확인 시간이 지났어요. 대화에서 다시 일정을 확인해 주세요." }, 410);

  let reply = `일정 ${data.length}개를 등록했어요.`;
  if (apiKey) {
    try {
      const quota = await supabase.rpc("consume_schedule_ai_quota");
      if (!quota.error && quota.data) reply = await writeScheduleReply(apiKey, { kind: "saved", count: data.length }) ?? reply;
    } catch {
      // The transaction succeeded even if the conversational receipt could not be generated.
    }
  }
  return scheduleJson({ events: data, reply });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return scheduleJson({ message: "이 페이지에서 다시 시도해 주세요." }, 403);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return scheduleJson({ message: "로그인이 필요해요." }, 401);

  const input = await readScheduleJson(request, maxChatRequestBytes);
  if (!input) return scheduleJson({ message: "일정 입력을 확인해 주세요." }, 400);

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (input.action === "confirm") {
    if (!isScheduleId(input.draftId)) return scheduleJson({ message: "확인할 일정이 없어요." }, 400);
    return confirmDraft(supabase, input.draftId, apiKey);
  }

  const messages = readChatMessages(input.messages ?? [{ role: "user", text: input.text }]);
  const { category, timeZone } = input;
  if (input.action !== "preview" || !messages || !isTimeZone(timeZone) || (category !== "personal" && category !== "shared")) {
    return scheduleJson({ message: "일정 문장과 일정 종류를 확인해 주세요." }, 400);
  }

  const draftId = isScheduleId(input.draftId) ? input.draftId : null;
  if (draftId && isChatConfirmation(messages[messages.length - 1].text)) return confirmDraft(supabase, draftId, apiKey);

  if (!apiKey) return scheduleJson({ message: "AI 일정 등록을 사용하려면 서버에 OpenAI API 키를 설정해 주세요." }, 503);
  const quota = await supabase.rpc("consume_schedule_ai_quota");
  if (quota.error) return scheduleJson({ message: scheduleDatabaseError }, 503);
  if (!quota.data) return scheduleJson({ message: "오늘의 AI 등록 횟수를 모두 사용했어요. 직접 등록을 이용해 주세요." }, 429);

  const now = new Date();
  let batch: ExtractedBatch;
  try {
    batch = await extractScheduleBatch(messages, category, !!draftId, timeZone, apiKey, now);
  } catch {
    return scheduleJson({ message: "문장을 해석하지 못했어요. 잠시 후 다시 시도해 주세요." }, 502);
  }
  if (batch.status !== "review") {
    return scheduleJson({
      reply: batch.reply,
      clarification: batch.reply,
      keepDraft: !!draftId && (batch.status === "chat" || batch.status === "unsupported"),
      reset: batch.status === "reset",
    });
  }

  const review = reviewBatch(batch, messages, dateKey(now, timeZone), timeZone, category);
  if (!review.entries) {
    let reply = "일정의 이름, 날짜와 시간을 다시 확인해 주세요.";
    try {
      reply = await writeScheduleReply(apiKey, { kind: "validation", issues: review.issues }) ?? reply;
    } catch {
      // Keep the draft blocked if the model cannot phrase the validation feedback.
    }
    return scheduleJson({ reply, clarification: reply });
  }

  const draft = await supabase.rpc("prepare_schedule_ai_draft", { p_entries: review.entries });
  if (draft.error || !draft.data) return scheduleJson({ message: scheduleDatabaseError }, 503);
  return scheduleJson({ reply: batch.reply, draft: { id: draft.data, category, events: review.events } });
}
