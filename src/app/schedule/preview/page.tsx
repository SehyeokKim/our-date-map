import { notFound } from "next/navigation";
import { ScheduleCalendar } from "@/components/schedule/ScheduleCalendar";
import { addDays, dateKey } from "@/lib/schedule/dates";
import type { ScheduleEvent } from "@/lib/schedule/dates";

const viewer = "preview-me";

export default function PreviewSchedulePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const referenceTime = new Date();
  const today = dateKey(referenceTime);
  const rows = [
    [0, "11:00", "디자인 리뷰", "성수", true],
    [0, "19:00", "저녁 약속", "연남동", false],
    [2, "15:00", "면접", "강남역", true],
    [4, "13:30", "전시회", "국립현대미술관", false],
    [7, "09:30", "병원 예약", "", true],
  ] as const;
  const events: ScheduleEvent[] = rows.map(([offset, time, title, location, mine], index) => ({
    id: `preview-${index}`, owner_id: mine ? viewer : "preview-partner", title,
    starts_at: `${addDays(today, offset)}T${time}:00+09:00`, ends_at: null, location: location || null,
    all_day: false, memo: null, reminder_minutes_before: null,
    shared_with_partner: true, category: index === 1 || index === 3 ? "shared" : "personal",
  }));
  return <ScheduleCalendar userId={viewer} referenceTime={referenceTime.toISOString()} previewEvents={events} />;
}
