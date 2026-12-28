import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTIVITIES, AcademySession, academyEarned, isLiveAcademyOutcome, prepareAcademy, validateAcademyOutcome, type ActivityId, type AcademyOptions } from '../academy/Academy';
import { academyFile, mutationEvidence, parseAcademyFile, verifyAcademy } from '../academy/AcademyEvidence';
import { parseTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { createMissionPlan } from '../missions/Plan';
import { ENGINE_VERSION } from '../robust/CompletedEpisode';

const example = parseTrainingArtifact(readFileSync('public/examples/floodplain-training.json','utf8'));
const fixture = JSON.parse(readFileSync('docs/fixtures/academy-outcomes.json','utf8'));
function finish(activity: ActivityId, options: AcademyOptions = {}, grant=32) {
  const s = new AcademySession(prepareAcademy(activity,{example,...options}));
  while (!s.result) s.advance(grant);
  return s.result;
}

describe('Academy experiments', () => {
  it.each(ACTIVITIES.map(a=>[a.id] as const))('reproduces measured %s flights through the mission runner', activity => {
    const session = new AcademySession(prepareAcademy(activity, {example}));
    while (!session.result) session.advance(32);
    const o = session.result;
    const expected=fixture.activities.find((r:{activity:string})=>r.activity===activity);
    expect(session.observations.map(row => row.firstAction)).toEqual(
      expected.flights.map((flight: {observations: {firstAction: unknown}}) => flight.observations.firstAction));
    expect(o.reports.map(r=>r.measurements.steps)).toEqual(expected.flights.map((r:{ticks:number})=>r.ticks));
    expect(o.reports.map(r=>r.events)).toEqual(expected.flights.map((r:{events:unknown})=>r.events));
    expect(o.reports.map(r=>r.measurements.energyUsed)).toEqual(expected.flights.map((r:{energyUsed:number})=>r.energyUsed));
    expect(academyEarned(o)).toBe(true);
    expect(isLiveAcademyOutcome(o)).toBe(true);
    const imported=parseAcademyFile(JSON.stringify(academyFile(o)));
    expect(imported).toEqual(o);
    expect(isLiveAcademyOutcome(imported)).toBe(false);
  });
  it('records the selected parent and actual changes at the seeded indices', () => {
    const o=finish('mutation');
    const m=mutationEvidence(o)!;
    expect(m.parent).toEqual(example.champion.genome);
    expect(m.changed).toEqual(fixture.activities.find((a:{activity:string})=>a.activity==='mutation').mutation.changed);
    expect(m.changed.length).toBe(8);
    expect(verifyAcademy(o,true).mutationRegeneration).toEqual({comparison:'exact',differingWeights:0,maxAbsoluteDifference:0});
    expect(verifyAcademy(o).flights.every(r=>r.comparison==='exact')).toBe(true);
    expect(finish('mutation',{},391)).toEqual(o);
    const modified=structuredClone(o);
    const policy=modified.reports[2].deployment.controller;
    if(policy.kind!=='neural') throw Error('Unexpected teaching fixture.');
    const unchanged=policy.genome.findIndex((v,i)=>v===m.parent[i]);
    policy.genome[unchanged]+=0.1;
    expect(()=>validateAcademyOutcome(modified)).toThrow(/parameter indices/);
    expect(()=>validateAcademyOutcome({...o,mutationSeed:-1})).toThrow();
  });
  it('uses serialized weights and the declared separate field in both generalization cases', () => {
    const o=finish('generalization');
    expect(o.reports.map(r=>r.status)).toEqual(['completed','failed']);
    expect(o.reports[1].reason).toBe('step-budget');
    expect(o.reports[1].measurements.collisions).toBe(0);
    expect(o.reports[0].deployment.controller).toEqual(o.reports[1].deployment.controller);
    expect(()=>validateAcademyOutcome({...o,reports:[o.reports[0],o.reports[0]]})).toThrow(/Evaluation field/);
    expect(()=>prepareAcademy('generalization',{example,evaluationCase:99})).toThrow(/field/);
  });
  it('freezes the input, stops inside a flight and cannot complete a cancelled session', () => {
    const draft={...createMissionPlan('power-outage').recommended};
    const session=new AcademySession(prepareAcademy('energy-challenge',{design:draft}));
    draft.battery='light';
    expect(session.runner.deployment.blueprint.battery).toBe('extended');
    session.advance(17); session.cancel(); session.advance(32);
    expect(session.executedTicks).toBe(17); expect(session.result).toBeNull();
    expect(()=>session.advance(513)).toThrow();
    expect(()=>new AcademySession({...session.setup})).toThrow(/Prepare/);
  });
  it('applies inclusive challenge thresholds only to eligible autonomous completions', () => {
    const gate=finish('gate-challenge'), energy=finish('energy-challenge'), survey=finish('survey-challenge');
    const changing=(o:typeof gate, delta:Partial<typeof gate.reports[0]['measurements']>)=>({
      ...o,reports:[{...o.reports[0],measurements:{...o.reports[0].measurements,...delta}}]
    });
    expect(academyEarned(changing(gate,{steps:600,collisions:0}))).toBe(true);
    expect(academyEarned(changing(gate,{steps:601}))).toBe(false);
    expect(academyEarned(changing(gate,{collisions:1}))).toBe(false);
    expect(academyEarned(changing(energy,{energyUsed:24}))).toBe(true);
    expect(academyEarned(changing(energy,{energyUsed:24.0001}))).toBe(false);
    expect(academyEarned(changing(survey,{energyUsed:20.0001}))).toBe(false);
    expect(academyEarned({...survey,reports:[{...survey.reports[0],events:[]}]})).toBe(false);
    expect(academyEarned({...gate,reports:[{...gate.reports[0],coreEngine:'navgenome-fixed-step-v2'}]})).toBe(false);
    expect(academyEarned({...gate,reports:[{...gate.reports[0],deployment:{...gate.reports[0].deployment,mode:'practice'}}]})).toBe(false);
    const rover=createMissionPlan('power-outage').recommended;
    expect(academyEarned(finish('energy-challenge',{design:{...rover,battery:'standard'}}))).toBe(true);
    expect(academyEarned(finish('energy-challenge',{design:{...rover,battery:'light'}}))).toBe(false);
    expect(fixture.engine).toBe(ENGINE_VERSION);
  });
  it('checks geometric fit and rejects extra flights, unknown activities and oversized lesson files', () => {
    expect(()=>prepareAcademy('fit',{chassis:'wide'})).toThrow(/Clearance/);
    const scan=finish('scan');
    expect(()=>validateAcademyOutcome({...scan, reports:scan.reports.slice(1)})).toThrow();
    expect(()=>validateAcademyOutcome({...scan, activity:'bogus'})).toThrow();
    expect(()=>validateAcademyOutcome({...scan,reports:[scan.reports[1],scan.reports[0]]})).toThrow();
    expect(()=>parseAcademyFile('é'.repeat(270000))).toThrow(/KiB/);
  });
});
