const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
const dateSlots = Array.from({ length: 42 }, (_, index) => index);

export default function ScheduleLoading() {
  return (
    <main className="flex min-h-dvh flex-col bg-surface text-ink" aria-busy="true">
      <p role="status" className="sr-only">달력을 여는 중입니다.</p>
      <div aria-hidden className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-3 pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:pt-6">
        <div className="mb-4 flex h-9 items-center justify-between px-2">
          <div className="h-5 w-32 rounded bg-surface-2" />
          <div className="h-4 w-10 rounded bg-surface-2" />
        </div>
        <div className="grid grid-cols-7 text-center">
          {weekdays.map((weekday, index) => (
            <span key={weekday} className={`py-2 text-xs font-semibold ${index === 0 ? "text-memory-strong" : "text-ink-muted"}`}>{weekday}</span>
          ))}
        </div>
        <div className="grid flex-1 grid-cols-7 grid-rows-[repeat(6,minmax(4.875rem,1fr))] motion-safe:animate-pulse sm:grid-rows-[repeat(6,minmax(6rem,1fr))]">
          {dateSlots.map((slot) => (
            <div key={slot} className="px-0.5 py-1.5 sm:p-2">
              <span className="mx-auto flex h-6 w-6 items-center justify-center sm:mx-0">
                <span className="h-2.5 w-3 rounded bg-surface-2" />
              </span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
