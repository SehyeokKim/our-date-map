import type { ScheduleCategory } from "@/lib/schedule/dates";

export const MAX_SCHEDULE_CHAT_LENGTH = 1800;
export const MAX_SCHEDULE_AI_EVENTS = 12;

export type ScheduleAiCandidate = {
  title: string;
  date: string;
  time: string;
  location: string | null;
  reminderMinutesBefore: number | null;
};

export type ScheduleAiDraft = {
  id: string;
  category: ScheduleCategory;
  events: ScheduleAiCandidate[];
};
