/** A slow paint can delay observation. It never changes the physics timestep. */
export const MAX_VISUAL_GAP_MS = 100;

interface FrameHost {
  now(): number;
  request(callback: FrameRequestCallback): number;
  cancel(id: number): void;
  hidden(): boolean;
  onVisibility(callback: () => void): () => void;
}

const browserFrames: FrameHost = {
  now: () => performance.now(),
  request: callback => requestAnimationFrame(callback),
  cancel: id => cancelAnimationFrame(id),
  hidden: () => document.hidden,
  onVisibility(callback) {
    document.addEventListener('visibilitychange', callback);
    return () => document.removeEventListener('visibilitychange', callback);
  },
};

interface Playback {
  fixedDt: number;
  speed: number;
  /** Advance whole consecutive steps and publish the new state. Return false after the final frame. */
  advance(ticks: number): boolean;
  onHidden(): void;
}

export function startVisualPlayback(playback: Playback, host: FrameHost = browserFrames): () => void {
  const millisecondsPerTick = 1000 * playback.fixedDt / playback.speed;
  if (!Number.isFinite(millisecondsPerTick) || millisecondsPerTick <= 0) throw new Error('Invalid playback rate.');
  let lastTime = host.now();
  let remainder = 0;
  let frame: number | null = null;
  let stopped = false;

  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame !== null) host.cancel(frame);
    removeVisibility();
  }
  function visibility() {
    if (!stopped && host.hidden()) {
      stop();
      playback.onHidden();
    }
  }
  function paint(time: number) {
    frame = null;
    visibility();
    if (stopped) return;
    const elapsed = Math.max(0, time - lastTime);
    lastTime = Math.max(lastTime, time);
    remainder += Math.min(elapsed, MAX_VISUAL_GAP_MS) / millisecondsPerTick;
    // Account for timestamps landing a few ulps short of an integral tick.
    const ticks = Math.floor(remainder + 1e-10);
    remainder -= ticks;
    if (ticks && !playback.advance(ticks)) { stop(); return; }
    if (!stopped) frame = host.request(paint);
  }

  const removeVisibility = host.onVisibility(visibility);
  visibility();
  if (!stopped) frame = host.request(paint);
  return stop;
}
