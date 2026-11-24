import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AcademySession, prepareAcademy, type ActivityId, type AcademyOptions } from '../academy/Academy';
import { lessonExplanation } from '../academy/LessonExplanation';
import { parseTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { createMissionPlan } from '../missions/Plan';
import { MissionRunner, freezeDeployment } from '../missions/MissionRunner';
import { describeRun, measuredDifference } from '../missions/RunExplanation';

function measure(id: ActivityId, options: AcademyOptions = {}) {
  const run = new AcademySession(prepareAcademy(id, options));
  while (!run.result) run.advance(128);
  return run.result;
}

describe('plain-language run results', () => {
  it('names the reached target, missed target and depleted battery from a frozen trial', () => {
    const plan = createMissionPlan('power-outage');
    const failed = measure('energy-challenge',{ design:{ ...plan.recommended, battery:'light' } }).reports[0];
    const text = describeRun(failed);
    expect(text).toContain('activated the emergency relay');
    expect(text).toContain('Unfinished target · Return to the charging bay');
    expect(text).toContain('ran out of charge at 13.50 seconds');
    expect(text).toContain('No contact was recorded');
    const stopped = new MissionRunner(freezeDeployment(plan,plan.recommended));
    stopped.advance(1); stopped.stop('cancelled');
    expect(describeRun(stopped.report())).toContain('cancelled');
    expect(describeRun(stopped.report())).not.toContain('time limit');
  });
  it('compares the actual time and energy deltas of the scanner and motor trials', () => {
    expect(lessonExplanation(measure('fit')).comparison).toContain('With the balanced motor, the robot used 10.073 energy units.');
    const scan = measure('scan'), power = measure('power');
    expect(lessonExplanation(scan).comparison).toContain('Both finished in 7.88 seconds');
    expect(lessonExplanation(scan).comparison).toContain('0.639 more energy units');
    expect(lessonExplanation(power).comparison).toContain('4.23 seconds sooner');
    expect(lessonExplanation(power).comparison).toContain('1.681 more energy units');
    const reverse = measuredDifference(power.reports[1],power.reports[0],'Eco','Sprint');
    expect(reverse).toContain('4.23 seconds later');
    expect(reverse).toContain('1.681 fewer energy units');
  });
  it('compares offspring with their parent and describes a timeout with zero contact', () => {
    const example = parseTrainingArtifact(readFileSync('public/examples/floodplain-training.json','utf8'));
    const mutation = measure('mutation',{example,mutationSeed:7});
    expect(lessonExplanation(mutation).comparison).toContain('2.85 seconds later');
    expect(describeRun(mutation.reports[2])).toContain('Movement was blocked on 187 steps');
    const transfer = measure('generalization',{example});
    const explanation = describeRun(transfer.reports[1]);
    expect(explanation).toContain('reached the field radio');
    expect(explanation).toContain('time limit');
    expect(explanation).toContain('Unfinished target · Reach the evacuation beacon');
    expect(explanation).toContain('No contact was recorded');
    expect(lessonExplanation(transfer).comparison).not.toMatch(/sooner|later|finished/);
  });
});
