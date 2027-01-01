import type { Tables } from "@/types/supabase";

export type ScheduleEvent = Omit<Tables<"schedule_events">, "request_id" | "time_zone">;
export type ScheduleCategory = ScheduleEvent["category"];
export const SCHEDULE_EVENT_FIELDS = "id, owner_id, title, starts_at, ends_at, all_day, memo, category, location, reminder_minutes_before, shared_with_partner";
export const MAX_SCHEDULE_MEMO_LENGTH = 4000;
export const SCHEDULE_ZONE = "Asia/Seoul";
export const DAY_MS = 86_400_000;
export type ScheduleRange = { start: string; end: string };

export function orderedDays(first: string, last: string): ScheduleRange {
  return first <= last ? { start: first, end: last } : { start: last, end: first };
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("ko-KR", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function dateKey(date: Date, timeZone = SCHEDULE_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(value: string, days: number) {
  return new Date(Date.parse(`${value}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

// UTC midnight is the stored calendar date for a date-only event in every viewer's time zone.
export function calendarDateStart(date: string) {
  return `${date}T00:00:00.000Z`;
}

export function scheduleEventDays(event: Pick<ScheduleEvent, "all_day" | "starts_at" | "ends_at">, timeZone: string): ScheduleRange {
  const zone = event.all_day ? "UTC" : timeZone;
  const start = dateKey(new Date(event.starts_at), zone);
  const end = event.ends_at ? dateKey(new Date(Date.parse(event.ends_at) - 1), zone) : start;
  return { start, end };
}

export function monthGrid(month: string) {
  const first = `${month}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function changeMonth(month: string, amount: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}

export function localStart(date: unknown, time: unknown, timeZone: string) {
  if (!isDateKey(date) || typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const local = `${date} ${time}`;
  const nominal = Date.parse(`${date}T${time}:00Z`);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const wallTime = (epoch: number) => {
    const parts = formatter.formatToParts(epoch);
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
    return `${value("year")}-${value("month")}-${value("day")} ${value("hour")}:${value("minute")}`;
  };
  const matches = new Set<number>();
  // Sample both sides of daylight-saving transitions, then verify the wall time round-trips uniquely.
  for (const probe of [nominal - DAY_MS, nominal, nominal + DAY_MS]) {
    const represented = wallTime(probe).replace(" ", "T");
    const offset = Date.parse(`${represented}:00Z`) - probe;
    const instant = nominal - offset;
    if (Number.isFinite(instant) && wallTime(instant) === local) matches.add(instant);
  }
  if (matches.size !== 1) return null;
  return new Date([...matches][0]).toISOString();
}

export function scheduleEnd(endDay: string, timeZone: string) {
  if (!isDateKey(endDay)) return null;
  const nextDay = addDays(endDay, 1);
  if (!isDateKey(nextDay)) return null;
  const midnight = localStart(nextDay, "00:00", timeZone);
  if (midnight) return midnight;

  // A time zone can skip or repeat midnight. Find the first instant beyond the inclusive last date.
  const nominal = Date.parse(nextDay);
  let before = nominal - 2 * DAY_MS;
  let after = nominal + 2 * DAY_MS;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (dateKey(new Date(middle), timeZone) < nextDay) before = middle;
    else after = middle;
  }
  return new Date(after).toISOString();
}
