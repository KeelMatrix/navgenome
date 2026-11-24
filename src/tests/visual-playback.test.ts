import { describe, expect, it } from 'vitest';
import { AcademySession, prepareAcademy } from '../academy/Academy';
import { startVisualPlayback } from '../rendering/VisualPlayback';

class Frames {
  time = 0;
  obscured = false;
  queue = new Map<number, FrameRequestCallback>();
  listeners = new Set<() => void>();
  private sequence = 0;
  now = () => this.time;
  hidden = () => this.obscured;
  request = (callback: FrameRequestCallback) => {
    this.queue.set(++this.sequence, callback);
    return this.sequence;
  };
  cancel = (id: number) => { this.queue.delete(id); };
  onVisibility = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  at(time: number) {
    this.time = time;
    const callbacks = [...this.queue.values()];
    this.queue.clear();
    callbacks.forEach(callback => callback(time));
  }
  hide() {
    this.obscured = true;
    this.listeners.forEach(listener => listener());
  }
}

describe('fixed-step observation clock', () => {
  it.each([30,60,144])('finishes the 333-tick first lesson after 5.55 seconds, rounded up to the next %i Hz paint', hz => {
    for (const speed of [1,8]) {
      const session = new AcademySession(prepareAcademy('fit'));
      const host = new Frames();
      let published = 0;
      startVisualPlayback({ fixedDt: session.runner.deployment.robot.fixedDt, speed, onHidden() {}, advance(ticks) {
        session.advance(ticks);
        published++;
        return !session.result;
      } }, host);
      for (let i = 1; !session.result && i <= 6 * hz; i++) host.at(1000 * i / hz);
      expect(session.result?.reports[0].measurements.steps).toBe(333);
      expect(host.now()).toBeCloseTo(Math.ceil(5.55 * hz / speed) * 1000 / hz, 8);
      expect(published).toBeGreaterThan(20);
      expect(host.queue.size).toBe(0);
    }
  });
  it.each([30, 60, 144])('publishes the same two real trials at %i Hz', hz => {
    const reference = new AcademySession(prepareAcademy('scan'));
    while (!reference.result) reference.advance(128);
    const session = new AcademySession(prepareAcademy('scan'));
    const frames = new Frames();
    const labels = new Set<number>();
    let publishedFinal = 0;
    startVisualPlayback({
      fixedDt: session.runner.deployment.robot.fixedDt, speed: 1, onHidden() {},
      advance(ticks) {
        session.advance(ticks);
        labels.add(session.flightIndex);
        if (session.result) publishedFinal++;
        return !session.result;
      },
    }, frames);
    for (let i = 1; i <= 17 * hz; i++) {
      frames.at(1000 * i / hz);
      if (i === hz) expect(session.executedTicks).toBe(60);
    }
    expect([...labels]).toEqual([0, 1]);
    expect(session.result).toEqual(reference.result);
    expect(publishedFinal).toBe(1);
    expect(frames.queue.size).toBe(0);
    expect(frames.listeners.size).toBe(0);
  });

  it('bounds each wall-clock gap, pauses immediately on hide, and starts a fresh clock on resume', () => {
    const host = new Frames();
    const counts: number[] = [];
    let paused = 0;
    const playback = { fixedDt: 1/60, speed: 4, advance: (ticks: number) => { counts.push(ticks); return true; }, onHidden: () => { paused++; } };
    const cancel = startVisualPlayback(playback, host);
    host.at(1000/60);
    host.at(5000);
    expect(counts).toEqual([4,24]);
    const lateFrame = [...host.queue.values()][0];
    host.hide();
    expect(paused).toBe(1);
    expect(host.queue.size).toBe(0);
    lateFrame(6000);
    cancel();
    expect(counts).toEqual([4,24]);
    host.at(8000);
    host.obscured = false;
    const stop = startVisualPlayback(playback, host);
    host.at(8000 + 1000/60);
    stop();
    expect(counts).toEqual([4,24,4]);
    expect(host.queue.size).toBe(0);
  });

  it('runs no steps or frames when the page is hidden before start', () => {
    const host = new Frames();
    host.hide();
    let paused = 0;
    startVisualPlayback({ fixedDt:1/60, speed:1, advance() { throw new Error('unexpected step'); }, onHidden() { paused++; } },host);
    expect(paused).toBe(1);
    expect(host.queue.size).toBe(0);
    expect(host.listeners.size).toBe(0);
  });
});
