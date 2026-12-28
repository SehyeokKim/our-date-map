import { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { WIDGET_REFRESH_PREFERENCE, WIDGET_SHORTCUT } from "@/lib/schedule/widget-client";

const button = "rounded-xl border border-line bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-2 disabled:opacity-50";

export function WidgetGuide({ userId, preview, onClose }: {
  userId: string;
  preview: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(() => !preview && typeof window !== "undefined" && localStorage.getItem(WIDGET_REFRESH_PREFERENCE) === userId);
  const secureOrigin = typeof window !== "undefined" && window.location.protocol === "https:";

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function changeConnection(method: "POST" | "DELETE") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/schedule/widget-token", { method });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      if (method === "POST") {
        setCode(JSON.stringify({ origin: window.location.origin, token: result.token }));
        setMessage("연결 코드를 발급했어요. 복사해서 Scriptable에 붙여넣으세요.");
      } else {
        setCode("");
        setMessage("이 계정의 위젯 연결을 해제했어요.");
        localStorage.removeItem(WIDGET_REFRESH_PREFERENCE);
        setAutoRefresh(false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "위젯 연결 설정을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(`${label} 복사했어요.`);
    } catch {
      setMessage("복사할 수 없어요. 텍스트를 길게 눌러 복사해 주세요.");
    }
  }

  async function copyScript() {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error();
      const script = fetch("/datemap-widget.js").then(async (response) => {
        if (!response.ok) throw new Error();
        return new Blob([await response.text()], { type: "text/plain" });
      });
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": script })]);
      setMessage("스크립트를 복사했어요.");
    } catch {
      setMessage("스크립트를 복사할 수 없어요. 다운로드 버튼을 이용해 주세요.");
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="widget-guide-title" onClose={onClose}
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-line bg-surface p-5 text-ink shadow-xl backdrop:bg-black/45 sm:p-7">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="widget-guide-title" className="font-display text-2xl">iPhone 위젯 설정</h2>
        <form method="dialog"><button aria-label="위젯 설정 닫기" className="rounded-xl p-2 hover:bg-surface-2"><X size={20} /></button></form>
      </div>
      <p className="mb-4 text-sm text-ink-muted">
        내 일정과 상대가 공유한 일정 중 오늘부터 7일치가 표시됩니다. iPhone에서는 접속 가능한 HTTPS 주소에서 설정하세요.
      </p>
      <ol className="ml-5 list-decimal space-y-4 text-sm leading-relaxed marker:font-bold marker:text-plan-strong">
        <li>
          <a className="inline-flex items-center gap-1 font-semibold text-plan-strong underline" href="https://apps.apple.com/kr/app/scriptable/id1405459188" target="_blank" rel="noreferrer">Scriptable 설치 <ExternalLink size={13} /></a>
          <p>Scriptable에서 새 스크립트를 만들고 이름을 <strong>DateMap</strong>으로 지정하세요. 아래 스크립트를 붙여넣으세요.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={button} onClick={copyScript}>스크립트 복사</button>
            <a className={button} href="/datemap-widget.js" download>스크립트 다운로드</a>
          </div>
        </li>
        <li>
          <p>연결 코드를 발급하고 복사하세요. Scriptable에서 <strong>DateMap</strong>을 한 번 실행해 코드를 입력하세요. 새 코드를 발급하면 기존 연결은 해제됩니다.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={preview || busy || !secureOrigin} className={button} onClick={() => changeConnection("POST")}>연결 코드 발급</button>
            {code && <button type="button" className={button} onClick={() => copy(code, "연결 코드를")}>연결 코드 복사</button>}
            <button type="button" disabled={preview || busy} className={button} onClick={() => changeConnection("DELETE")}>위젯 연결 해제</button>
          </div>
          {code && <input aria-label="위젯 연결 코드" className="mt-2 w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm" type="password" value={code} onFocus={(event) => event.currentTarget.select()} readOnly />}
        </li>
        <li>홈 화면을 길게 눌러 <strong>Scriptable</strong> 위젯을 추가한 뒤, 위젯 편집에서 스크립트를 <strong>DateMap</strong>으로 선택하세요. 위젯 안의 <strong>↻</strong>를 누르면 지원되는 기기에서 위젯이 다시 조회합니다.</li>
        <li>
          <p><strong>선택 사항</strong> · 단축어 앱에서 <strong>RefreshCalendar</strong>를 만들고, Scriptable의 <strong>Run Script</strong>에서 DateMap을 선택하세요. 입력은 <strong>refresh</strong>로 설정하세요. 기기에 <strong>Refresh All Widgets</strong> 동작이 있으면 이어서 추가하세요.</p>
          <label className="mt-2 flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-plan" checked={autoRefresh} disabled={preview} onChange={(event) => {
              const enabled = event.currentTarget.checked;
              setAutoRefresh(enabled);
              if (enabled) localStorage.setItem(WIDGET_REFRESH_PREFERENCE, userId);
              else localStorage.removeItem(WIDGET_REFRESH_PREFERENCE);
            }} />
            DateMap을 열거나 일정을 저장할 때 단축어 실행 요청
          </label>
          <a href={WIDGET_SHORTCUT} className="mt-2 inline-block font-semibold text-plan-strong underline">단축어 실행 테스트</a>
          <p className="mt-2 text-ink-muted">실행 확인창이 뜰 수 있고, 홈 화면에 적용되는 시점은 iOS가 정합니다.</p>
        </li>
      </ol>
      {message && <p className="mt-4 rounded-xl bg-plan-tint p-3 text-sm text-plan-strong" role="status">{message}</p>}
    </dialog>
  );
}
