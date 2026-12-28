import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/Simulation';
import { deriveDesign, STARTERS } from '../garage/Blueprint';
import { GARAGE_YARD, Playground, wheelCommand } from '../garage/Playground';
import { isSegmentClear } from '../environments/Reachability';

describe('garage test yard', () => {
  it('turns clockwise on right input by driving the left wheel faster', () => {
    const right = wheelCommand(new Set(['ArrowRight']));
    expect(right.leftWheel).toBeGreaterThan(right.rightWheel);
    const left = wheelCommand(new Set(['ArrowLeft']));
    expect(left.rightWheel).toBeGreaterThan(left.leftWheel);
  });
  it('offers a narrow shortcut for the compact chassis and an outside route for every starter', () => {
    const passageStart = { x: 112, y: 132 }, passageEnd = { x: 190, y: 132 };
    expect(isSegmentClear(GARAGE_YARD, passageStart, passageEnd, deriveDesign(STARTERS[0]!).robot.radius)).toBe(true);
    expect(isSegmentClear(GARAGE_YARD, passageStart, passageEnd, deriveDesign(STARTERS[2]!).robot.radius)).toBe(false);
    for (const draft of STARTERS) expect(new Playground(draft, 'reactive').simulation.state.done).toBe(false);
  });
  it('records one wheel command per step and replays identical traces across frame schedules', () => {
    const slowFrames = new Playground(STARTERS[0]!, 'manual');
    const fastFrames = new Playground(STARTERS[0]!, 'manual');
    for (const key of ['ArrowUp','ArrowRight','ArrowDown']) {
      slowFrames.release(); fastFrames.release();
      slowFrames.manual.held.add(key); fastFrames.manual.held.add(key);
      for(let i=0;i<60;i++) fastFrames.advance(1/60);
      for(let i=0;i<20;i++) slowFrames.advance(1/20);
    }
    expect(slowFrames.simulation.state.steps).toBe(180);
    expect(slowFrames.manual.actions).toEqual(fastFrames.manual.actions);
    expect(slowFrames.simulation.result()).toEqual(fastFrames.simulation.result());
    let step = 0;
    const replay = new Simulation(structuredClone(GARAGE_YARD), deriveDesign(STARTERS[0]!).robot, {
      reset(){ step=0; }, act(){ return slowFrames.manual.actions[step++]!; },
    });
    for(let i=0; i<180; i++) replay.step();
    expect(replay.result()).toEqual(slowFrames.simulation.result());
  });
  it('holds a frozen design, releases input, and consumes nothing between simulation advances', () => {
    const draft = { ...STARTERS[0]! };
    const run = new Playground(draft, 'manual');
    draft.rays = 15; draft.name = 'Edited'; draft.battery = 'extended';
    expect(run.blueprint).toEqual(STARTERS[0]); expect(run.simulation.config.lidarCount).toBe(9);
    run.manual.held.add('KeyW'); run.advance(1/60); run.release();
    const paused = run.simulation.state.energyRemaining;
    run.snapshot(); run.advance(0); expect(run.simulation.state.energyRemaining).toBe(paused);
    run.advance(1/60);
    expect(run.manual.actions.at(-1)).toEqual({ leftWheel:0,rightWheel:0 });
    expect(run.simulation.state.linearVelocity).toBe(0);
  });
  it('maps arrow keys and WASD to the same bounded differential-drive commands', () => {
    expect(wheelCommand(new Set(['ArrowUp','ArrowLeft']))).toEqual(wheelCommand(new Set(['KeyW','KeyA'])));
    expect(wheelCommand(new Set(['KeyW','KeyS','KeyD','KeyA']))).toEqual({ leftWheel:0, rightWheel:0 });
  });
});
