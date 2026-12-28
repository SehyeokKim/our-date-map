import { createClient } from "@/lib/supabase/server";
import { extractScheduleBatch, type ExtractedBatch } from "@/lib/schedule/ai";
import { readExplicitSchedule } from "@/lib/schedule/ai-dates";
import { dateKey, isDateKey, isTimeZone, localStart, type ScheduleCategory } from "@/lib/schedule/dates";
import { isSameOrigin, scheduleJson } from "@/lib/schedule/http";
import { isReminderOffset, isScheduleId, plainScheduleText, readScheduleJson, scheduleDatabaseError } from "@/lib/schedule/validation";
import { MAX_SCHEDULE_AI_EVENTS, MAX_SCHEDULE_CHAT_LENGTH, type ScheduleAiCandidate } from "@/types/schedule-ai";

function reviewBatch(batch: ExtractedBatch, text: string, referenceDay: string, timeZone: string, category: ScheduleCategory) {
  if (batch.status === "too_many" || batch.events.length > MAX_SCHEDULE_AI_EVENTS) {
    return { clarification: `한 번에 ${MAX_SCHEDULE_AI_EVENTS}개까지 확인할 수 있어요. 일정을 나눠서 보내 주세요.` };
  }
  if (batch.status !== "review" || !batch.events.length) return { clarification: "등록할 일정의 이름, 날짜, 시간을 적어 주세요." };

  const events: ScheduleAiCandidate[] = [];
  const entries: { title: string; starts_at: string; time_zone: string; category: ScheduleCategory; location: string | null; reminder_minutes_before: number | null }[] = [];
  const questions: string[] = [];
  let nextExcerptStart = 0;
  let previousDate: string | undefined;
  for (const [index, item] of batch.events.entries()) {
    const source = plainScheduleText(item.sourceText, text.length);
    const start = source ? text.indexOf(source, nextExcerptStart) : -1;
    if (!source || start < 0) {
      questions.push(`${index + 1}번째 일정을 구분할 수 있게 날짜·시간·이름을 한 줄에 적어 주세요.`);
      continue;
    }
    nextExcerptStart = start + source.length;

    const explicit = readExplicitSchedule(source, referenceDay, previousDate);
    const date = explicit.date ?? item.date;
    const time = explicit.time ?? item.time;
    const title = plainScheduleText(item.title, 100);
    const location = item.location == null || item.location === "" ? null : plainScheduleText(item.location, 160);
    const reminder = item.reminderMinutesBefore ?? null;
    const label = title && source.includes(title) ? `‘${title}’` : `${index + 1}번째 일정`;

    if (explicit.multiple) questions.push(`${label}의 날짜와 시간 한 쌍을 한 줄에 적어 주세요.`);
    else if (explicit.invalidDate || !isDateKey(date) || (item.status === "missing_date" && !explicit.date)) {
      questions.push(`${label}의 날짜를 확인해 주세요.`);
    } else if (explicit.invalidTime || explicit.ambiguousTime || typeof time !== "string" || (item.status === "missing_time" && !explicit.time)) {
      questions.push(`${label}은 몇 시인가요? 오전·오후 또는 24시간제로 적어 주세요.`);
    } else if (item.status === "missing_title" || !title || !source.includes(title)) {
      questions.push(`${label}의 이름을 확인해 주세요.`);
    } else if ((item.location && (!location || !source.includes(location))) || !isReminderOffset(reminder)) {
      questions.push(`${label}의 장소나 알림 시간을 다시 확인해 주세요.`);
    } else {
      const startsAt = localStart(date, time, timeZone);
      if (!startsAt) {
        questions.push(`${label}의 시간을 선택한 시간대에서 정확히 정할 수 없어요. 시간을 확인해 주세요.`);
        continue;
      }
      events.push({ title, date, time, location, reminderMinutesBefore: reminder });
      entries.push({ title, starts_at: startsAt, time_zone: timeZone, category, location, reminder_minutes_before: reminder });
      previousDate = date;
    }
  }
  return questions.length ? { clarification: questions.join("\n") } : { events, entries };
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return scheduleJson({ message: "이 페이지에서 다시 시도해 주세요." }, 403);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return scheduleJson({ message: "로그인이 필요해요." }, 401);

  const input = await readScheduleJson(request, 8192);
  if (!input) return scheduleJson({ message: "일정 입력을 확인해 주세요." }, 400);

  if (input.action === "confirm") {
    if (!isScheduleId(input.draftId)) return scheduleJson({ message: "확인할 일정이 없어요." }, 400);
    const { data, error } = await supabase.rpc("confirm_schedule_ai_draft", { p_draft_id: input.draftId });
    if (error) return scheduleJson({ message: scheduleDatabaseError }, 503);
    if (!Array.isArray(data) || !data.length) return scheduleJson({ message: "확인 시간이 지났어요. 메시지를 다시 보내 주세요." }, 410);
    return scheduleJson({ events: data });
  }

  const text = plainScheduleText(typeof input.text === "string" ? input.text.replace(/\s+/gu, " ") : null, MAX_SCHEDULE_CHAT_LENGTH);
  const { category, timeZone } = input;
  if (input.action !== "preview" || !text || !isTimeZone(timeZone) || (category !== "personal" && category !== "shared")) {
    return scheduleJson({ message: "일정 문장과 일정 종류를 확인해 주세요." }, 400);
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return scheduleJson({ message: "AI 일정 등록을 사용하려면 서버에 OpenAI API 키를 설정해 주세요." }, 503);
  const quota = await supabase.rpc("consume_schedule_ai_quota");
  if (quota.error) return scheduleJson({ message: scheduleDatabaseError }, 503);
  if (!quota.data) return scheduleJson({ message: "오늘의 AI 등록 횟수를 모두 사용했어요. 직접 등록을 이용해 주세요." }, 429);

  const now = new Date();
  let batch: ExtractedBatch;
  try {
    batch = await extractScheduleBatch(text, timeZone, apiKey, now);
  } catch {
    return scheduleJson({ message: "문장을 해석하지 못했어요. 잠시 후 다시 시도해 주세요." }, 502);
  }
  const review = reviewBatch(batch, text, dateKey(now, timeZone), timeZone, category);
  if (!review.entries) return scheduleJson({ clarification: review.clarification });

  const draft = await supabase.rpc("prepare_schedule_ai_draft", { p_entries: review.entries });
  if (draft.error || !draft.data) return scheduleJson({ message: scheduleDatabaseError }, 503);
  return scheduleJson({ draft: { id: draft.data, category, events: review.events } });
}
