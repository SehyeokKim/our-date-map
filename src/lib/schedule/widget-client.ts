import { useEffect } from "react";

export const WIDGET_SHORTCUT = "shortcuts://run-shortcut?name=RefreshCalendar";
export const WIDGET_REFRESH_PREFERENCE = "datemap.widget.auto-refresh";
let lastLaunch = 0;

export function requestWidgetRefresh(userId: string, reason: "open" | "save") {
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
  try {
    if (localStorage.getItem(WIDGET_REFRESH_PREFERENCE) !== userId) return;
    // Returning from Shortcuts can fire a foreground event. Throttle only that event, not an explicit save.
    const previous = Number(sessionStorage.getItem(WIDGET_REFRESH_PREFERENCE)) || lastLaunch;
    if (reason === "open" && Date.now() - previous < 120_000) return;
    lastLaunch = Date.now();
    sessionStorage.setItem(WIDGET_REFRESH_PREFERENCE, String(lastLaunch));
    window.location.href = WIDGET_SHORTCUT;
  } catch {
    // The calendar and its database writes run independently of the device shortcut.
  }
}

export function useWidgetRefreshOnOpen(userId?: string) {
  useEffect(() => {
    if (!userId) return;
    const onOpen = () => {
      if (document.visibilityState === "visible") requestWidgetRefresh(userId, "open");
    };
    onOpen();
    document.addEventListener("visibilitychange", onOpen);
    return () => document.removeEventListener("visibilitychange", onOpen);
  }, [userId]);
}
