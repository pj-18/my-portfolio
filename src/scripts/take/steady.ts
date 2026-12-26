/** Frames per verdict. */
const WINDOW = 45;

/**
 * Steps the quality down if this device can't hold a steady picture. Some are held to 30 frames a second
 * whatever they draw (an iPhone saving power): there a lesser picture is no faster, so the best one comes back.
 * Call the result with how long each frame took, before drawing: a change of resolution clears the canvas.
 */
export function steady(soften: () => void, restore: () => void) {
  let slow = 0;
  let counted = -WINDOW; // the first frames are busy uploading
  let first = 0; // the average at the best quality, once that was too slow
  let held: boolean | null = null; // null until one step down has shown which it is
  return (ms: number) => {
    if (document.hidden || ms > 400) return;
    if (++counted <= 0) return;
    slow += ms;
    if (counted < WINDOW) return;
    const average = slow / counted;
    counted = slow = 0;
    if (first && held === null) {
      held = first < 37 && Math.abs(average - first) < 3;
      if (held) return restore();
    }
    if (average <= (held ? 40 : 25)) return;
    first ||= average;
    soften();
  };
}
