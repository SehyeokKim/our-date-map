import { isDateKey } from "./dates";

const datePattern = /(?<![\d-])(?:(?:(\d{4})년\s*|(작년|올해|내년)\s*)?(\d{1,2})월\s*(\d{1,2})일|(?:(\d{4})-|(작년|올해|내년)\s+)?(\d{1,2})-(\d{1,2})(?![\d-]))/g;
const timePattern = /(?<!\d)(?:(오전|오후)\s*)?(\d{1,2})(?:\s*:\s*(\d{2})(?!\d)|\s*시(?!간)(?:\s*(?:(\d{1,2})\s*분|(반)))?)/g;
const twoDigits = (value: number | string) => String(value).padStart(2, "0");

export function readExplicitSchedule(text: string, referenceDay: string, previousDate?: string, periodHint?: "오전" | "오후") {
  const dates = new Set<string>();
  const times = new Set<string>();
  const ambiguousTimes = new Set<string>();
  let invalidDate = false;
  let invalidTime = false;
  const referenceYear = Number(referenceDay.slice(0, 4));

  for (const [, koreanYear, koreanRelative, koreanMonth, koreanDay, numericYear, numericRelative, numericMonth, numericDay] of text.matchAll(datePattern)) {
    const relative = koreanRelative ?? numericRelative;
    const year = koreanYear ?? numericYear ?? (relative
      ? referenceYear + (relative === "내년" ? 1 : relative === "작년" ? -1 : 0)
      : (previousDate ?? referenceDay).slice(0, 4));
    const date = `${year}-${twoDigits(koreanMonth ?? numericMonth)}-${twoDigits(koreanDay ?? numericDay)}`;
    if (isDateKey(date)) dates.add(date);
    else invalidDate = true;
  }

  for (const [, period, rawHour, clockMinutes, spokenMinutes, half] of text.matchAll(timePattern)) {
    const hour = Number(rawHour);
    const minutes = Number(clockMinutes ?? spokenMinutes ?? (half ? 30 : 0));
    if (hour > 23 || minutes > 59 || (period && (hour < 1 || hour > 12))) {
      invalidTime = true;
    } else if (period) {
      times.add(`${twoDigits((hour % 12) + (period === "오후" ? 12 : 0))}:${twoDigits(minutes)}`);
    } else if (hour === 0 || hour >= 13 || rawHour.startsWith("0") || (clockMinutes && rawHour.length === 2)) {
      times.add(`${twoDigits(hour)}:${twoDigits(minutes)}`);
    } else if (periodHint) {
      times.add(`${twoDigits((hour % 12) + (periodHint === "오후" ? 12 : 0))}:${twoDigits(minutes)}`);
    } else {
      ambiguousTimes.add(`${twoDigits(hour % 12)}:${twoDigits(minutes)}`);
    }
  }

  const date = dates.size === 1 ? [...dates][0] : null;
  const time = times.size === 1 ? [...times][0] : null;
  if (time) ambiguousTimes.delete(`${twoDigits(Number(time.slice(0, 2)) % 12)}:${time.slice(3)}`);
  return { date, time, invalidDate, invalidTime, ambiguousTime: ambiguousTimes.size > 0, multiple: dates.size > 1 || times.size > 1 };
}
