import { createClient } from "@/lib/supabase/server";
import { addDays, calendarDateStart, DAY_MS, isDateKey, isTimeZone, localStart, MAX_SCHEDULE_MEMO_LENGTH, scheduleEnd, SCHEDULE_EVENT_FIELDS } from "@/lib/schedule/dates";
import { isSameOrigin, scheduleJson } from "@/lib/schedule/http";
import type { ScheduleEvent } from "@/lib/schedule/dates";
import { isReminderOffset, isScheduleId, plainScheduleText, readScheduleJson, readScheduleMemo, scheduleDatabaseError } from "@/lib/schedule/validation";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return scheduleJson({ message: "로그인이 필요해요." }, 401);

  const params = new URL(request.url).searchParams;
  const start = params.get("start");
  const end = params.get("end");
  if (!isDateKey(start) || !isDateKey(end) || start >= end || Date.parse(end) - Date.parse(start) > 62 * DAY_MS) {
    return scheduleJson({ message: "일정 조회 기간을 확인해 주세요." }, 400);
  }

  const events: ScheduleEvent[] = [];
  const pageSize = 500;
  const lower = `${addDays(start, -1)}T00:00:00Z`;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("schedule_events").select(SCHEDULE_EVENT_FIELDS)
      // Include adjacent UTC days so all offsets are covered. The calendar groups events by local date.
      .or(`starts_at.gte.${lower},ends_at.gt.${lower}`).lt("starts_at", `${addDays(end, 1)}T00:00:00Z`)
      .order("starts_at").order("id").range(offset, offset + pageSize - 1);
    if (error) return scheduleJson({ message: scheduleDatabaseError }, 503);
    events.push(...data);
    if (data.length < pageSize) return scheduleJson({ events });
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return scheduleJson({ message: "이 페이지에서 다시 시도해 주세요." }, 403);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return scheduleJson({ message: "로그인이 필요해요." }, 401);

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return scheduleJson({ message: "일정 입력을 확인해 주세요." }, 415);
  }

  const input = await readScheduleJson(request, MAX_SCHEDULE_MEMO_LENGTH * 4 + 1024);
  if (!input) return scheduleJson({ message: "일정 입력을 확인해 주세요." }, 400);

  const { requestId, timeZone, source } = input;
  const category = input.category ?? "personal";
  if (source === "chat") return scheduleJson({ message: "AI로 작성한 일정은 채팅에서 내용을 확인한 뒤 등록해 주세요." }, 400);
  if (!isScheduleId(requestId) || !isTimeZone(timeZone) || (category !== "personal" && category !== "shared") || source !== "manual") {
    return scheduleJson({ message: "일정 입력을 확인해 주세요." }, 400);
  }
  if (input.shared !== undefined && input.shared !== true) {
    return scheduleJson({ message: "화면을 새로고침하고 개인 일정 또는 공유 일정을 선택해 주세요." }, 400);
  }

  const findExisting = () => supabase.from("schedule_events").select(SCHEDULE_EVENT_FIELDS)
    .eq("owner_id", user.id).eq("request_id", requestId).maybeSingle();
  const existing = await findExisting();
  if (existing.error) return scheduleJson({ message: scheduleDatabaseError }, 503);
  if (existing.data) return scheduleJson({ event: existing.data });

  const title = plainScheduleText(input.title, 100);
  const memo = readScheduleMemo(input.memo);
  const location = input.location == null || input.location === "" ? null : plainScheduleText(input.location, 160);
  const reminder = input.reminderMinutesBefore ?? null;
  const allDay = input.time == null || input.time === "";

  if (!title || !isDateKey(input.date)) return scheduleJson({ message: "일정 제목과 날짜를 확인해 주세요." }, 400);
  if (memo === undefined || (input.location && !location) || !isReminderOffset(reminder)) {
    return scheduleJson({ message: "일정 메모 또는 세부 정보를 확인해 주세요." }, 400);
  }
  const startsAt = allDay ? calendarDateStart(input.date) : localStart(input.date, input.time, timeZone);
  if (!startsAt) return scheduleJson({ message: "선택한 시간대에서 날짜와 시간을 하나로 결정할 수 없어요. 입력을 확인해 주세요." }, 400);

  let endsAt: string | null = null;
  if (input.endDate != null) {
    if (!isDateKey(input.endDate) || input.endDate < input.date || Date.parse(input.endDate) - Date.parse(input.date) >= 42 * DAY_MS) {
      return scheduleJson({ message: "달력에서 시작 날짜와 끝 날짜를 다시 선택해 주세요." }, 400);
    }
    if (input.endDate > input.date) {
      endsAt = scheduleEnd(input.endDate, allDay ? "UTC" : timeZone);
      if (!endsAt || endsAt <= startsAt) return scheduleJson({ message: "선택한 일정의 마지막 날짜를 확인해 주세요." }, 400);
    }
  }

  const { error } = await supabase.from("schedule_events").insert({
    owner_id: user.id, request_id: requestId, title, starts_at: startsAt, ends_at: endsAt, all_day: allDay, memo, location,
    category, time_zone: timeZone, reminder_minutes_before: reminder, shared_with_partner: true,
  });
  if (error && error.code !== "23505") return scheduleJson({ message: scheduleDatabaseError }, 503);
  const saved = await findExisting();
  if (saved.error || !saved.data) return scheduleJson({ message: scheduleDatabaseError }, 503);
  return scheduleJson({ event: saved.data }, error ? 200 : 201);
}
