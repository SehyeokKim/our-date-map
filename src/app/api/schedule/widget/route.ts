import { createScheduleWidgetClient } from "@/lib/supabase/server";
import { isTimeZone, SCHEDULE_ZONE } from "@/lib/schedule/dates";
import { scheduleJson } from "@/lib/schedule/http";

export async function GET(request: Request) {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return scheduleJson({ message: "위젯 연결이 필요해요." }, 401);
  const timeZone = new URL(request.url).searchParams.get("timeZone") ?? SCHEDULE_ZONE;
  if (!isTimeZone(timeZone)) return scheduleJson({ message: "시간대를 확인해 주세요." }, 400);

  const { data, error } = await createScheduleWidgetClient().rpc("get_schedule_widget_events", {
    p_token: token,
    p_time_zone: timeZone,
  });
  if (error) return scheduleJson({ message: "위젯 일정을 불러오지 못했어요." }, 503);
  if (!data) return scheduleJson({ message: "위젯 연결이 만료됐어요. 다시 연결해 주세요." }, 401);
  return scheduleJson(data);
}
