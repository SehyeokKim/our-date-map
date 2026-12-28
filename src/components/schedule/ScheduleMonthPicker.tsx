import { useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

const months = Array.from({ length: 12 }, (_, index) => index + 1);
const minYear = 1001;
const maxYear = 9998;
const iconButton = "p-2.5 hover:text-plan-strong focus-visible:outline-2 focus-visible:outline-plan disabled:opacity-40";

export function ScheduleMonthPicker({ month, onSelectMonth, onToday }: {
  month: string;
  onSelectMonth: (month: string) => void;
  onToday: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [currentYear, monthNumber] = month.split("-");
  const [yearInput, setYearInput] = useState(currentYear);
  const year = Number(yearInput);
  const validYear = year >= minYear && year <= maxYear;
  const stepYear = validYear ? year : Number(currentYear);

  return (
    <>
      <h1 id="calendar-title" className="font-display text-xl tabular-nums sm:text-2xl">
        <button type="button" aria-haspopup="dialog" className="flex items-center gap-1 px-1 py-1 hover:text-plan-strong" onClick={() => {
          setYearInput(currentYear);
          dialog.current?.showModal();
        }}>
          {currentYear}년 {Number(monthNumber)}월 <ChevronDown size={15} aria-hidden />
        </button>
      </h1>
      <dialog ref={dialog} aria-labelledby="month-picker-title" className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xs overflow-y-auto rounded-2xl bg-surface p-4 text-ink shadow-xl backdrop:bg-black/45">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="month-picker-title" className="font-display text-lg">년월 이동</h2>
          <form method="dialog"><button aria-label="년월 선택 닫기" className={iconButton}><X size={18} aria-hidden /></button></form>
        </div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <button type="button" aria-label="이전 해" disabled={stepYear <= minYear} className={iconButton} onClick={() => setYearInput(String(stepYear - 1))}><ChevronLeft size={18} aria-hidden /></button>
          <label className="flex items-center gap-1 text-sm font-semibold">
            <span className="sr-only">연도</span>
            <input type="text" inputMode="numeric" maxLength={4} value={yearInput} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setYearInput(event.target.value.replace(/[^0-9]/g, ""))}
              className="w-15 bg-transparent px-1 py-2 text-center text-base tabular-nums underline-offset-4 focus-visible:underline focus-visible:outline-none" />년
          </label>
          <button type="button" aria-label="다음 해" disabled={stepYear >= maxYear} className={iconButton} onClick={() => setYearInput(String(stepYear + 1))}><ChevronRight size={18} aria-hidden /></button>
        </div>
        <div className="grid grid-cols-4 gap-1.5" aria-label="월 선택">
          {months.map((number) => {
            const target = `${year}-${String(number).padStart(2, "0")}`;
            const selected = target === month;
            return (
              <button key={number} type="button" aria-pressed={selected} disabled={!validYear}
                className={`px-2 py-2.5 text-sm font-semibold disabled:opacity-40 ${selected ? "text-plan-strong underline underline-offset-4" : "hover:text-plan-strong"}`}
                onClick={() => { onSelectMonth(target); dialog.current?.close(); }}>{number}월</button>
            );
          })}
        </div>
        <button type="button" className="mt-3 w-full py-2 text-sm font-semibold text-plan-strong hover:underline" onClick={() => { onToday(); dialog.current?.close(); }}>오늘</button>
      </dialog>
    </>
  );
}
