// icon-color: green; icon-glyph: calendar-alt;
/* global Alert, args, Color, config, DateFormatter, Device, Font, Keychain, ListWidget, Request, Script, URLScheme */

const connectionKey = "datemap.schedule.connection.v1";
const cacheKey = "datemap.schedule.cache.v1";
const shortcutRun = args.shortcutParameter === "refresh" || args.queryParameters?.mode === "refresh";

function stored(key) {
  try {
    return Keychain.contains(key) ? JSON.parse(Keychain.get(key)) : null;
  } catch {
    return null;
  }
}

function remove(key) {
  if (Keychain.contains(key)) Keychain.remove(key);
}

async function setup() {
  const prompt = new Alert();
  prompt.title = "DateMap 위젯 연결";
  prompt.message = "DateMap의 일정 메뉴 → 온보딩 가이드에서 발급한 연결 코드를 붙여넣으세요.";
  prompt.addSecureTextField("연결 코드");
  prompt.addAction("연결");
  prompt.addCancelAction("취소");
  if (await prompt.presentAlert() < 0) return null;

  let value;
  try {
    value = JSON.parse(prompt.textFieldValue(0));
  } catch {
    return null;
  }
  if (!value || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(value.origin) || !/^[0-9a-f]{64}$/.test(value.token)) return null;
  remove(cacheKey);
  Keychain.set(connectionKey, JSON.stringify(value));
  return value;
}

async function getSchedules(connection) {
  let request;
  try {
    const timeZone = typeof Intl === "undefined" ? "Asia/Seoul" : Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul";
    request = new Request(`${connection.origin}/api/schedule/widget?timeZone=${encodeURIComponent(timeZone)}`);
    request.headers = { Authorization: `Bearer ${connection.token}` };
    request.timeoutInterval = 8;
    request.onRedirect = () => null;
    const body = await request.loadJSON();
    if (request.response.statusCode !== 200 || !Array.isArray(body.events)) throw new Error("Invalid widget response");
    const result = { events: body.events, updatedAt: body.updatedAt, savedAt: Date.now() };
    Keychain.set(cacheKey, JSON.stringify(result));
    return result;
  } catch {
    if (request?.response?.statusCode === 401) {
      remove(connectionKey);
      remove(cacheKey);
      return { message: "DateMap에서 다시 연결해 주세요." };
    }
    const cached = stored(cacheKey);
    if (cached && Date.now() - cached.savedAt < 86_400_000) return { ...cached, stale: true };
    return { message: "일정을 불러오지 못했어요." };
  }
}

function format(value, pattern) {
  const formatter = new DateFormatter();
  formatter.locale = "ko_KR";
  formatter.dateFormat = pattern;
  return formatter.string(new Date(value));
}

function formatCalendarDate(value) {
  const date = new Date(value);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

function render(connection, result) {
  const widget = new ListWidget();
  const background = Color.dynamic(new Color("f3f6ed"), new Color("1b241e"));
  const ink = Color.dynamic(new Color("22392d"), new Color("d9e9da"));
  const mild = Color.dynamic(new Color("52675b"), new Color("a1b6a7"));
  const accent = Color.dynamic(new Color("3d6d55"), new Color("a0d2b4"));
  widget.backgroundColor = background;
  widget.setPadding(12, 14, 12, 14);
  widget.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);
  widget.url = connection ? `${connection.origin}/schedule` : URLScheme.forRunningScript();

  const title = widget.addText("DateMap 일정");
  title.font = Font.boldSystemFont(14);
  title.textColor = ink;
  widget.addSpacer(6);

  const family = config.widgetFamily || "medium";
  const rows = result.events?.slice(0, family === "small" ? 2 : family === "medium" ? 3 : 7) ?? [];
  for (const event of rows) {
    const formatDay = event.all_day ? formatCalendarDate : (value) => format(value, "M/d");
    const date = event.ends_at
      ? `${formatDay(event.starts_at)}–${formatDay(Date.parse(event.ends_at) - 1)}`
      : event.all_day ? formatCalendarDate(event.starts_at) : format(event.starts_at, "M/d HH:mm");
    const kind = event.category === "shared" ? " · 함께" : event.is_own ? "" : " · 상대";
    const text = widget.addText(`${date}  ${event.title}${kind}`);
    text.font = Font.mediumSystemFont(11);
    text.textColor = event.is_own ? ink : accent;
    text.lineLimit = 1;
    text.minimumScaleFactor = 0.8;
    widget.addSpacer(4);
  }
  if (!rows.length) {
    const text = widget.addText(result.message || "다가오는 일정이 없어요.");
    text.font = Font.systemFont(11);
    text.textColor = mild;
  }

  widget.addSpacer();
  const footer = widget.addStack();
  footer.centerAlignContent();
  if (result.updatedAt) {
    const stamp = footer.addText(`${result.stale ? "최근 성공" : "갱신"} ${format(result.updatedAt, "HH:mm")}`);
    stamp.font = Font.systemFont(9);
    stamp.textColor = mild;
    footer.addSpacer();
  }
  if (connection && typeof footer.addRefreshButton === "function" && Number(Device.systemVersion().split(".")[0]) >= 17) {
    footer.addRefreshButton("↻");
  }
  return widget;
}

async function main() {
  let connection = stored(connectionKey);
  const interactive = config.runsInApp && !shortcutRun && !config.runsWithSiri;
  if (!connection && interactive) connection = await setup();
  let result = connection ? await getSchedules(connection) : { message: "Scriptable에서 DateMap을 실행해 연결하세요." };
  if (interactive && connection && !stored(connectionKey)) {
    const replacement = await setup();
    if (replacement) result = await getSchedules(replacement);
  }
  const widget = render(stored(connectionKey), result);
  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else if (shortcutRun || config.runsWithSiri) {
    Script.setShortcutOutput(!result.stale && result.updatedAt ? "DateMap 일정 조회 완료" : result.message || "최근 일정 유지");
  } else if (interactive) {
    await widget.presentMedium();
  }
}

try {
  await main();
} finally {
  Script.complete();
}
