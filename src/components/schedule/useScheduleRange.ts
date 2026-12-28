import { useEffect, useRef, useState } from "react";
import { orderedDays, type ScheduleRange } from "@/lib/schedule/dates";

const holdTime = 330;
const scrollDistance = 9;

type Gesture = {
  source: "mouse" | "touch";
  id: number;
  first: string;
  last: string;
  x: number;
  y: number;
  held: boolean;
};

export function useScheduleRange(onSelect: (range: ScheduleRange) => void) {
  const gridRef = useRef<HTMLDivElement>(null);
  const ignoreClickUntil = useRef(0);
  const [dragRange, setDragRange] = useState<ScheduleRange | null>(null);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    let gesture: Gesture | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function dayAt(x: number, y: number) {
      const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-schedule-day]");
      return cell && grid?.contains(cell) ? cell.dataset.scheduleDay : undefined;
    }

    function begin(source: Gesture["source"], id: number, x: number, y: number) {
      const day = dayAt(x, y);
      if (!day) return;
      ignoreClickUntil.current = 0;
      gesture = { source, id, first: day, last: day, x, y, held: source === "mouse" };
      if (source === "touch") timer = setTimeout(() => {
        if (!gesture) return;
        gesture.held = true;
        setDragRange(orderedDays(gesture.first, gesture.last));
      }, holdTime);
    }

    function move(x: number, y: number) {
      if (!gesture) return;
      const day = dayAt(x, y);
      if (!day || day === gesture.last) return;
      gesture.last = day;
      setDragRange(orderedDays(gesture.first, day));
    }

    function clear() {
      clearTimeout(timer);
      gesture = null;
      setDragRange(null);
    }

    function finish(event: Event) {
      const range = gesture?.held && gesture.first !== gesture.last ? orderedDays(gesture.first, gesture.last) : null;
      clear();
      if (!range) return;
      if (event.cancelable) event.preventDefault();
      ignoreClickUntil.current = performance.now() + 300;
      onSelect(range);
    }

    function mouseDown(event: PointerEvent) {
      if (event.pointerType === "mouse" && event.button === 0) begin("mouse", event.pointerId, event.clientX, event.clientY);
    }

    function mouseMove(event: PointerEvent) {
      if (gesture?.source !== "mouse" || gesture.id !== event.pointerId) return;
      if (event.buttons & 1) move(event.clientX, event.clientY);
      else clear();
    }

    function mouseUp(event: PointerEvent) {
      if (gesture?.source === "mouse" && gesture.id === event.pointerId) finish(event);
    }

    function touchStart(event: TouchEvent) {
      if (event.touches.length !== 1) return clear();
      const touch = event.touches[0];
      begin("touch", touch.identifier, touch.clientX, touch.clientY);
    }

    function touchMove(event: TouchEvent) {
      if (gesture?.source !== "touch") return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== gesture.id) return clear();
      if (!gesture.held) {
        if (Math.hypot(touch.clientX - gesture.x, touch.clientY - gesture.y) > scrollDistance) clear();
        return;
      }
      if (event.cancelable) event.preventDefault();
      move(touch.clientX, touch.clientY);
    }

    function touchEnd(event: TouchEvent) {
      if (gesture?.source === "touch" && Array.from(event.changedTouches).some((touch) => touch.identifier === gesture?.id)) finish(event);
    }

    grid.addEventListener("pointerdown", mouseDown);
    window.addEventListener("pointermove", mouseMove);
    window.addEventListener("pointerup", mouseUp);
    window.addEventListener("pointercancel", clear);
    grid.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("touchend", touchEnd, { passive: false });
    window.addEventListener("touchcancel", clear);
    return () => {
      clearTimeout(timer);
      grid.removeEventListener("pointerdown", mouseDown);
      window.removeEventListener("pointermove", mouseMove);
      window.removeEventListener("pointerup", mouseUp);
      window.removeEventListener("pointercancel", clear);
      grid.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", clear);
    };
  }, [onSelect]);

  return { gridRef, dragRange, ignoreClickUntil };
}
