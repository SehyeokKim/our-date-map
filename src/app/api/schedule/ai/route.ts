import { createClient } from "@/lib/supabase/server";
import { extractScheduleBatch, type ExtractedBatch } from "@/lib/schedule/ai";
import { readScheduleDateEvidence } from "@/lib/schedule/ai-dates";
import { calendarDateStart, dateKey, isDateKey, isTimeZone, type ScheduleCategory } from "@/lib/schedule/dates";
import { isSameOrigin, scheduleJson } from "@/lib/schedule/http";
import { isScheduleId, plainScheduleText, readScheduleJson, readScheduleMemo, scheduleDatabaseError } from "@/lib/schedule/validation";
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
  if (!Array.isArray(value) || value.length > MAX_SCHEDULE_CHAT_MESSAGES) return null;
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
    return { clarification: `한 번에 ${MAX_SCHEDULE_AI_EVENTS}개까지 등록할 수 있어요. 등록할 일정의 날짜와 제목을 알려 주세요.` };
  }

  const events: ScheduleAiCandidate[] = [];
  const entries: { title: string; starts_at: string; all_day: true; memo: string | null; time_zone: string; category: ScheduleCategory }[] = [];
  const questions: string[] = [];
  let previousDate: string | undefined;
  for (const [index, item] of batch.events.entries()) {
    const title = plainScheduleText(item.title, 100);
    const titleQuotes = readEventQuotes(item.titleSources, messages);
    if (!title || !titleQuotes?.some((quote) => quote.includes(title))) {
      questions.push(`${index + 1}번째 일정의 제목을 알려 주세요.`);
      continue;
    }

    const dateQuotes = readEventQuotes(item.dateSources, messages);
    const explicit = readScheduleDateEvidence(dateQuotes ?? [], referenceDay, previousDate);
    const date = explicit.date ?? item.date;
    if (explicit.invalid || !isDateKey(date)) {
      questions.push(`‘${title}’의 날짜를 알려 주세요.`);
      continue;
    }

    const memoQuotes = readEventQuotes(item.memoSources, messages);
    const memo = memoQuotes && readScheduleMemo([...new Set(memoQuotes)].join("\n"));
    if (!memoQuotes || memo === undefined) {
      questions.push(`‘${title}’의 메모를 확인하지 못했어요. 내용을 나눠서 다시 보내 주세요.`);
      continue;
    }
    events.push({ title, date, memo });
    entries.push({ title, starts_at: calendarDateStart(date), all_day: true, memo, time_zone: timeZone, category });
    previousDate = date;
  }
  return questions.length ? { clarification: questions.join("\n") } : { events, entries };
}

async function confirmDraft(supabase: Awaited<ReturnType<typeof createClient>>, draftId: string) {
  const { data, error } = await supabase.rpc("confirm_schedule_ai_draft", { p_draft_id: draftId });
  if (error) return scheduleJson({ message: scheduleDatabaseError }, 503);
  if (!Array.isArray(data) || !data.length) return scheduleJson({ message: "확인 시간이 지났어요. 대화에서 다시 일정을 확인해 주세요." }, 410);

  return scheduleJson({ events: data });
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
    return confirmDraft(supabase, input.draftId);
  }

  const messages = readChatMessages(input.messages ?? [{ role: "user", text: input.text }]);
  const { category, timeZone } = input;
  if (input.action !== "preview" || !messages || !isTimeZone(timeZone) || (category !== "personal" && category !== "shared")) {
    return scheduleJson({ message: "일정 문장과 일정 종류를 확인해 주세요." }, 400);
  }

  const draftId = isScheduleId(input.draftId) ? input.draftId : null;
  if (draftId && isChatConfirmation(messages[messages.length - 1].text)) return confirmDraft(supabase, draftId);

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
  if (!review.entries) return scheduleJson({ reply: review.clarification, clarification: review.clarification });

  const draft = await supabase.rpc("prepare_schedule_ai_draft", { p_entries: review.entries });
  if (draft.error || !draft.data) return scheduleJson({ message: scheduleDatabaseError }, 503);
  return scheduleJson({ reply: batch.reply, draft: { id: draft.data, category, events: review.events, savedReply: batch.savedReply } });
}
