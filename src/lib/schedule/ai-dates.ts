import { addDays, isDateKey } from "./dates";

const datePattern = /(?<![\d-])(?:(?:(\d{4})년\s*|(작년|올해|내년)\s*)?(\d{1,2})월\s*(\d{1,2})일|(?:(\d{4})-|(작년|올해|내년)\s+)?(\d{1,2})-(\d{1,2})(?![\d-]))/g;
const dateReference = /\d{1,2}\s*(?:월|일)|\d{1,2}[./-]\d{1,2}|오늘|내일|모레|글피|어제|그제|요일|주말|(?:이번|다음|지난)\s*(?:주|달)|(?:\d+|하루|이틀|사흘|나흘)\s*(?:일\s*)?(?:뒤|후|전)|월말|월초|말일|설날|추석|크리스마스|신정|\b(?:today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|january|february|march|april|may|june|july|august|september|october|november|december)\b/iu;
const relativeDays: Record<string, number> = { 오늘: 0, 내일: 1, 모레: 2, 내일모레: 2, 글피: 3, 어제: -1, 그제: -2 };
const twoDigits = (value: number | string) => String(value).padStart(2, "0");

export function readScheduleDateEvidence(quotes: string[], referenceDay: string, previousDate?: string) {
  const dates = new Set<string>();
  let invalid = false;
  const referenceYear = Number(referenceDay.slice(0, 4));

  for (const quote of quotes) {
    const relativeDay = quote.match(/^(오늘|내일|모레|내일모레|글피|어제|그제)(?:에|로)?$/u)?.[1];
    if (relativeDay) dates.add(addDays(referenceDay, relativeDays[relativeDay]));
    for (const [, koreanYear, koreanRelative, koreanMonth, koreanDay, numericYear, numericRelative, numericMonth, numericDay] of quote.matchAll(datePattern)) {
      const relative = koreanRelative ?? numericRelative;
      const year = koreanYear ?? numericYear ?? (relative
        ? referenceYear + (relative === "내년" ? 1 : relative === "작년" ? -1 : 0)
        : (previousDate ?? referenceDay).slice(0, 4));
      const date = `${year}-${twoDigits(koreanMonth ?? numericMonth)}-${twoDigits(koreanDay ?? numericDay)}`;
      if (isDateKey(date)) dates.add(date);
      else invalid = true;
    }
  }

  return { date: dates.size === 1 ? [...dates][0] : null, invalid: invalid || dates.size > 1 || !quotes.some((quote) => dateReference.test(quote)) };
}
