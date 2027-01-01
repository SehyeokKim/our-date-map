import { MAX_SCHEDULE_MEMO_LENGTH } from "./dates";

export const scheduleDatabaseError = "일정 데이터베이스에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";

export function isScheduleId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function plainScheduleText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength && !/[<>\u0000-\u001f\u007f]/u.test(text) ? text : null;
}

export function readScheduleMemo(value: unknown) {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\r\n?/g, "\n").trim();
  if (text.length > MAX_SCHEDULE_MEMO_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return undefined;
  return text || null;
}

export function isReminderOffset(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10080);
}

export async function readScheduleJson(request: Request, maxBytes = 4096): Promise<Record<string, unknown> | null> {
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length")) > maxBytes) return null;
    const text = await request.text();
    if (Buffer.byteLength(text) > maxBytes) return null;
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
