import { describe, expect, it, vi } from 'vitest';
import { AcademySession, prepareAcademy, validateAcademyOutcome, type AcademyOptions, type ActivityId } from '../academy/Academy';
import { AcademyDesk } from '../academy/AcademyDesk';

function run(desk:AcademyDesk, activity:ActivityId = 'fit', options:AcademyOptions = {}) {
  desk.select(activity); desk.start(prepareAcademy(activity,options));
  while (desk.playing) desk.advance(12);
  return desk.measured!;
}
describe('Academy workbench', () => {
  it('keeps the frozen measured robot while editing, visiting another activity, or leaving the workspace', () => {
    const desk = new AcademyDesk(), measurement = run(desk);
    desk.edit({fitMotor:'eco'});
    desk.select('power'); desk.leave(); desk.select('fit');
    expect(desk.measured).toBe(measurement);
    expect(desk.draft.fitMotor).toBe('eco');
    expect(measurement.outcome.reports[0].deployment.blueprint.motor).toBe('balanced');
    expect(() => desk.start(prepareAcademy('fit',{fitMotor:'eco'}))).toThrow(/Save or discard/);
    expect(desk.job).toBeNull();
    desk.discard(measurement);
    expect(run(desk,'fit',{fitMotor:'eco'}).outcome.reports[0].measurements.steps).toBe(485);
  });
  it('keeps one paused job on departure and grants ticks only to the selected active run', () => {
    const desk = new AcademyDesk();
    desk.start(prepareAcademy('fit')); desk.advance(4);
    const frozen = desk.job;
    desk.leave(); desk.advance(20);
    expect(frozen?.session.executedTicks).toBe(4);
    desk.select('scan'); desk.resume();
    expect(desk.playing).toBe(false);
    expect(() => desk.start(prepareAcademy('scan'))).toThrow(/paused run/);
    desk.select('fit'); desk.resume(); desk.advance(2);
    expect(desk.job).toBe(frozen);
    expect(frozen?.session.executedTicks).toBe(6);
    desk.cancel(); expect(desk.advance(4)).toBe(false);
    expect(desk.measured).toBeNull();
  });
  it('publishes the reference endpoint, carries remaining grants and leaves the final trial frame available', () => {
    const desk = new AcademyDesk();
    const setup = prepareAcademy('scan');
    const headless = new AcademySession(setup);
    while (!headless.result) headless.advance(512);
    desk.select('scan'); desk.start(setup);
    const session = desk.job!.session;
    desk.advance(472); desk.advance(4);
    expect([session.flightIndex,session.runner.steps,session.runner.status]).toEqual([0,473,'completed']);
    desk.advance(1);
    expect([session.flightIndex,session.runner.steps,session.executedTicks]).toEqual([1,4,477]);
    while (desk.playing) desk.advance(8);
    expect(desk.measured?.outcome).toEqual(headless.result);
    expect(desk.measured?.session.runner.steps).toBe(473);
    expect(desk.advance(4)).toBe(false);
  });
  it('does not relabel the active activity or issue a second write after a delayed save', async () => {
    const desk = new AcademyDesk(), measured = run(desk);
    let resolve!: () => void;
    const write = vi.fn(() => new Promise<void>(done => { resolve = done; }));
    const saved = desk.save(measured,write);
    const began = desk.context; desk.select('scan'); desk.leave();
    expect(desk.context).not.toBe(began);
    expect(await desk.save(measured,write)).toBe(false);
    expect(desk.discard(measured)).toBe(false);
    resolve();
    expect(await saved).toBe(true);
    expect(desk.activity).toBe('scan');
    expect(desk.measured).toBe(measured);
    expect(measured.outcome.activity).toBe('fit');
    expect(measured.saveState).toBe('saved');
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('retries a failed save with identical evidence and compares only the next matching activity', async () => {
    const desk = new AcademyDesk(), first = run(desk);
    const write = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValueOnce(undefined);
    expect(await desk.save(first,write)).toBe(false);
    expect(first.saveError).toBe('quota');
    desk.edit({fitMotor:'eco'});
    expect(await desk.save(first,write)).toBe(true);
    expect(write.mock.calls.map(args => args[0])).toEqual([first.outcome,first.outcome]);
    const second = run(desk,'fit',{fitMotor:'eco'});
    expect(second.previous).toBe(first.outcome);
    expect(second.saveState).toBe('unsaved');
    const exported = JSON.parse(JSON.stringify(second.outcome));
    expect(validateAcademyOutcome(exported)).toEqual(second.outcome);
    desk.select('fit',first.outcome,'imported');
    expect(desk.measured).toBe(second);
    expect(desk.archive?.origin).toBe('imported');
    expect(await desk.save(first,write)).toBe(false);
  });
});
