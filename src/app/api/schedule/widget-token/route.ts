import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, scheduleJson } from "@/lib/schedule/http";

async function changeToken(request: Request, issue: boolean) {
  if (!isSameOrigin(request)) return scheduleJson({ message: "이 페이지에서 다시 시도해 주세요." }, 403);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return scheduleJson({ message: "로그인이 필요해요." }, 401);

  const { data: token, error } = await supabase.rpc("replace_schedule_widget_token", { p_enabled: issue });
  if (error) return scheduleJson({ message: "위젯 연결 설정을 저장하지 못했어요." }, 503);
  return scheduleJson({ token });
}

export function POST(request: Request) {
  return changeToken(request, true);
}

export function DELETE(request: Request) {
  return changeToken(request, false);
}
