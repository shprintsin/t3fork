/** Horizontal travel, in wheel pixels, that switches one tab. */
const SWIPE_DISTANCE = 120;
/** A pause this long between wheel events ends the gesture, including the touchpad's momentum. */
const GESTURE_GAP_MS = 250;

function scrollsHorizontally(target: EventTarget | null): boolean {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    if (node.scrollWidth <= node.clientWidth + 1) continue;
    const overflowX = getComputedStyle(node).overflowX;
    if (overflowX === "auto" || overflowX === "scroll") return true;
  }
  return false;
}

/** A two-finger horizontal swipe on a touchpad moves one tab per gesture. */
export function installTabSwipe(onSwipe: (step: 1 | -1) => void, when: () => boolean): () => void {
  let travel = 0;
  let lastAt = Number.NEGATIVE_INFINITY;
  let settled = false;
  const onWheel = (event: WheelEvent) => {
    if (event.timeStamp - lastAt > GESTURE_GAP_MS) {
      travel = 0;
      settled = false;
    }
    lastAt = event.timeStamp;
    if (settled || event.shiftKey || event.ctrlKey) return;
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    // Wide code blocks and tables keep their own horizontal scrolling for the whole gesture.
    if (scrollsHorizontally(event.target)) {
      settled = true;
      return;
    }
    travel += event.deltaX;
    if (Math.abs(travel) < SWIPE_DISTANCE || !when()) return;
    settled = true;
    onSwipe(travel > 0 ? 1 : -1);
  };
  window.addEventListener("wheel", onWheel, { passive: true });
  return () => window.removeEventListener("wheel", onWheel);
}
