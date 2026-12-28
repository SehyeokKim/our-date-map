import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, Heart, MapPin, Menu, Smartphone, Sparkles, UserRound } from "lucide-react";
import type { LucideProps } from "lucide-react";
import type { ScheduleCategory } from "@/lib/schedule/dates";
import { WidgetGuide } from "./WidgetGuide";

const menuItem = "flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-semibold text-ink hover:text-plan-strong focus-visible:outline-2 focus-visible:outline-plan";

function FilledHeart(props: LucideProps) {
  return <Heart {...props} fill="currentColor" />;
}

function SideBySideUsers({ size, strokeWidth, className }: { size: number; strokeWidth: number; className: string }) {
  const personSize = size * 0.75;
  return (
    <span className="relative inline-flex" aria-hidden>
      <UserRound size={personSize} strokeWidth={strokeWidth} className={className} />
      <UserRound size={personSize} strokeWidth={strokeWidth} className={`${className} -ms-1`} />
      <FilledHeart size={size * 0.46} strokeWidth={1.1} absoluteStrokeWidth
        className="pointer-events-none absolute top-[82%] left-1/2 -translate-x-1/2 -translate-y-1/2 text-memory-strong" />
    </span>
  );
}

const scopes = {
  all: { label: "모두 보기", icon: SideBySideUsers, color: "text-plan-strong" },
  personal: { label: "개인 일정", icon: UserRound, color: "text-plan-strong" },
  shared: { label: "공유 일정", icon: SideBySideUsers, color: "text-plan-strong" },
} as const;
const categories = ["personal", "shared"] as const;
const filterOptions = ["personal", "all"] as const;

export type ScheduleScope = (typeof filterOptions)[number];

function ToolbarMenu({ label, icon, children }: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div ref={menu} className="relative shrink-0"
      onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape" && open) close(); }}>
      <button ref={trigger} type="button" aria-label={label} aria-expanded={open} aria-controls={panelId}
        className="flex size-10 items-center justify-center hover:text-plan-strong focus-visible:outline-2 focus-visible:outline-plan sm:size-11"
        onClick={() => setOpen((value) => !value)}>{icon}</button>
      <div id={panelId} hidden={!open} onClick={close}
        className="absolute right-0 top-full z-20 mt-1 min-w-42 rounded-xl bg-surface p-1.5 shadow-[var(--shadow-card)]">
        {children}
      </div>
    </div>
  );
}

export function ScheduleScopeFilter({ scope, onScopeChange }: {
  scope: ScheduleScope;
  onScopeChange: (scope: ScheduleScope) => void;
}) {
  const selected = scopes[scope];
  const SelectedIcon = selected.icon;
  return (
    <ToolbarMenu label={`일정 필터 · ${selected.label}`} icon={<SelectedIcon size={20} strokeWidth={1.7} className={selected.color} aria-hidden />}>
      {filterOptions.map((value) => {
        const { icon: ScopeIcon, label, color } = scopes[value];
        return (
          <button key={value} type="button" aria-pressed={scope === value} className={menuItem} onClick={() => onScopeChange(value)}>
            <span className="inline-flex w-7 shrink-0 justify-center" aria-hidden>
              <ScopeIcon size={17} strokeWidth={1.7} className={color} />
            </span>
            {label}
            {scope === value && <Check size={15} aria-hidden className="ml-auto text-plan-strong" />}
          </button>
        );
      })}
    </ToolbarMenu>
  );
}

export function ScheduleCategoryPicker({ category, onChange, disabled }: {
  category: ScheduleCategory;
  onChange: (category: ScheduleCategory) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-x-5" role="group" aria-label="일정 종류">
      {categories.map((value) => {
        const { icon: CategoryIcon, label, color } = scopes[value];
        const selected = value === category;
        return (
          <button key={value} type="button" aria-pressed={selected} disabled={disabled} onClick={() => onChange(value)}
            className={`inline-flex min-h-10 items-center gap-1.5 text-sm disabled:opacity-50 ${selected ? "font-semibold text-plan-strong underline underline-offset-4" : "text-ink-muted hover:text-plan-strong"}`}>
            <span className="inline-flex w-7 justify-center" aria-hidden><CategoryIcon size={17} strokeWidth={1.7} className={color} /></span>
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function ScheduleMenu({ userId, preview, onAddWithAi }: { userId: string; preview: boolean; onAddWithAi: () => void }) {
  const [guideOpen, setGuideOpen] = useState(false);

  return (
    <>
      <ToolbarMenu label="일정 메뉴" icon={<Menu size={21} aria-hidden />}>
        <Link href="/" prefetch={false} className={menuItem}>
          <MapPin size={16} aria-hidden /> 데이트맵
        </Link>
        <button type="button" className={menuItem} aria-haspopup="dialog" onClick={() => requestAnimationFrame(onAddWithAi)}>
          <Sparkles size={16} aria-hidden /> AI로 일정 등록
        </button>
        <button type="button" className={menuItem} aria-haspopup="dialog" onClick={() => setGuideOpen(true)}>
          <Smartphone size={16} aria-hidden /> 온보딩 가이드
        </button>
      </ToolbarMenu>
      {guideOpen && <WidgetGuide userId={userId} preview={preview} onClose={() => setGuideOpen(false)} />}
    </>
  );
}
