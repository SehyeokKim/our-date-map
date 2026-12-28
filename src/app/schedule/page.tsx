import { redirect } from "next/navigation";
import { ScheduleCalendar } from "@/components/schedule/ScheduleCalendar";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "일정 · DateMap" };

export default async function SchedulePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  return <ScheduleCalendar key={user.id} userId={user.id} referenceTime={new Date().toISOString()} />;
}
