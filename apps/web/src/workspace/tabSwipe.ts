/** Horizontal travel, in wheel pixels, that switches one screen. */
const SWIPE_DISTANCE = 120;
/** Pinch travel (a touchpad pinch arrives as a wheel event with Ctrl held) that opens or closes the overview. */
const PINCH_DISTANCE = 40;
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

/**
 * A two-finger horizontal swipe on a touchpad moves one screen per gesture; pinching in shows every
 * window, pinching out goes back.
 */
export function installTabSwipe(
  onSwipe: (step: 1 | -1) => void,
  onPinch: (zoomOut: boolean) => void,
  when: () => boolean,
): () => void {
  let travel = 0;
  let pinch = 0;
  let lastAt = Number.NEGATIVE_INFINITY;
  let settled = false;
  const onWheel = (event: WheelEvent) => {
    if (event.timeStamp - lastAt > GESTURE_GAP_MS) {
      travel = 0;
      pinch = 0;
      settled = false;
    }
    lastAt = event.timeStamp;
    if (settled || event.shiftKey) return;
    if (event.ctrlKey) {
      pinch += event.deltaY;
      if (Math.abs(pinch) < PINCH_DISTANCE || !when()) return;
      settled = true;
      onPinch(pinch > 0);
      return;
    }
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
