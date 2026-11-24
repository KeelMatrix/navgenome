import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AcademySession, prepareAcademy } from '../academy/Academy';
import { STARTERS, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { missionTrainedPolicy, parseTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { freezeDeployment, MissionRunner } from '../missions/MissionRunner';
import { replayMission } from '../missions/Evidence';
import { createMissionPlan } from '../missions/Plan';
import { LIBRARY_LIMITS, parseLibrary, PersonalLibrary } from '../personal/PersonalLibrary';
import type { LibraryStore, StoredGarage } from '../personal/LibraryStore';

class MemoryStore implements LibraryStore {
  record: StoredGarage | null = null;
  quota = false;
  denied = false;
  async read() { if (this.denied) throw new Error('Access denied'); return this.record; }
  async commit(expected:number,next:StoredGarage,previous:string|null) {
    if (this.denied) throw new Error('Access denied');
    if (this.quota) throw new Error('Quota exceeded');
    if (expected !== (this.record?.revision ?? 0) || previous !== (this.record?.json ?? null)) throw new Error('Another tab changed the Garage.');
    this.record = next;
  }
}
const shelf = async (store = new MemoryStore()) => {
  const library = new PersonalLibrary(store); await library.load(); return library;
};
const seedFile = parseTrainingArtifact(readFileSync('public/examples/floodplain-training.json','utf8'));
const first = createMissionPlan('first-response');
const design = first.recommended;
const flight = () => new MissionRunner(freezeDeployment(first,design)).finish();
const flightId = '12345678123456781234567812345678';
function challenge(design?: Blueprint) {
  const run = new AcademySession(prepareAcademy('gate-challenge',{design}));
  while (!run.result) run.advance(32);
  return run.result;
}

describe('durable personal Garage', () => {
  it('reopens the preceding saved local result for the same activity, skipping imported history and other activities', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const first = challenge(), priorId = await lib.saveAcademy(first);
    const imported = await lib.importAcademy(JSON.parse(JSON.stringify(first)));
    const other = new AcademySession(prepareAcademy('scan'));
    while (!other.result) other.advance(32);
    await lib.saveAcademy(other.result);
    const second = challenge({...first.reports[0].deployment.blueprint,motor:'sprint'});
    const currentId = await lib.saveAcademy(second);
    const reopened = await shelf(db);
    expect(reopened.savedComparison(priorId).previous).toBeUndefined();
    expect(reopened.savedComparison(imported)).toMatchObject({origin:'imported',previous:undefined});
    expect(reopened.savedComparison(currentId)).toEqual({origin:'local',outcome:second,previous:first});
    await reopened.deleteInvestigation(priorId);
    expect(reopened.savedComparison(currentId).previous).toBeUndefined();
  });
  it('retries only the pending Academy result and selects its measured revision atomically', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const measured = challenge(), other = challenge();
    await lib.saveRobot(design);
    db.quota = true;
    await expect(lib.saveAcademy(measured)).rejects.toThrow(/quota/i);
    expect(lib.data.selectedRobotId).toBe(design.id);
    expect(parseLibrary(lib.export(true)).investigations).toHaveLength(1);
    db.quota = false;
    await expect(lib.saveAcademy(other)).rejects.toThrow(/pending/i);
    const saved = await lib.saveAcademy(measured);
    expect(lib.data.selectedRobotId).toBe(measured.reports[0].deployment.blueprint.id);
    expect((await shelf(db)).outcome(saved)).toEqual(measured);
    await lib.saveRobot(design);
    expect(await lib.saveAcademy(measured)).toBe(saved);
    expect(lib.data.selectedRobotId).toBe(design.id);
    expect(lib.data.investigations).toHaveLength(1);
  });
  it('adopts an exported investigation atomically as imported evidence with zero earned milestones', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const incoming = JSON.parse(JSON.stringify(challenge()));
    db.quota = true;
    await expect(lib.importAcademy(incoming)).rejects.toThrow(/quota/i);
    expect(lib.data.investigations).toHaveLength(0);
    expect(lib.data.attempts).toHaveLength(0);
    db.quota = false;
    await lib.retry();
    await lib.importAcademy(incoming);
    expect(lib.data.investigations).toMatchObject([{origin:'imported', earned:false}]);
    expect(lib.data.attempts).toHaveLength(1);
    expect(lib.records()).toEqual([]);
    const copy = await shelf(db);
    expect(copy.outcome(copy.data.investigations[0].id)).toEqual(incoming);
  });
  it('saves a flight and revision together, keeping independent names, finishes, stable identities and archived evidence', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const report = flight();
    await lib.saveRobot(validateBlueprint({...design,motor:'sprint'}));
    const id = await lib.saveFlight('First responder',report,flightId);
    expect((await shelf(db)).data.robots[0]).toMatchObject({currentRevision:2,blueprint:design});
    expect(lib.data.attempts[0]).toMatchObject({id,robotId:design.id,revision:2,workflow:'mission',origin:'local'});
    await lib.saveRobot(validateBlueprint({...design,motor:'sprint',name:'Lark',finish:'indigo'}));
    await lib.saveFlight('same live finish',report,flightId);
    expect(lib.data.attempts).toHaveLength(1);
    expect(lib.data.robots[0]).toMatchObject({currentRevision:1,blueprint:{motor:'sprint',name:'Lark',finish:'indigo'}});
    expect(lib.data.robots[0].revisions).toHaveLength(2);
    const clone = await lib.cloneRobot(design.id);
    expect(clone).not.toBe(design.id);
    expect(lib.data.robots[1].revisions).toHaveLength(1);
    await lib.deleteRobot(design.id);
    await lib.saveFlight('duplicate while archived',report,flightId);
    expect(lib.data.robots[0].archived).toBe(true);
    const restored = await shelf(db);
    expect(restored.data.selectedRobotId).toBe(clone);
    expect(restored.data.attempts[0].report.deployment.blueprint).toEqual(design);
    expect(replayMission(restored.data.attempts[0].report).comparison).toBe('exact');
    expect(Object.isFrozen(restored.data.attempts[0].report.measurements)).toBe(true);
  });

  it('stores several names and full frozen provenance; deletion of one controller leaves its flight replayable', async () => {
    const lib = await shelf();
    const a = await lib.saveController('Field controller',seedFile,'example');
    const b = await lib.saveController('Field backup',seedFile,'imported');
    expect(a).not.toBe(b);
    await lib.renameController(a,'Rescue dispatch');
    const d = freezeDeployment(first,seedFile.plan.blueprint,missionTrainedPolicy(seedFile));
    const report = new MissionRunner(d).finish();
    await lib.saveAttempt('Flown weights',report,'imported');
    const packed = JSON.parse(lib.export());
    expect(packed.artifacts).toHaveLength(1);
    expect(packed.controllers.map((c:{artifact:number})=>c.artifact)).toEqual([0,0]);
    expect(packed.attempts[0].report.deployment.controller).not.toHaveProperty('training');
    expect(packed.attempts[0].training).toBe(0);
    await lib.deleteController(a); await lib.deleteController(b);
    const rebuilt = parseLibrary(lib.export());
    expect(rebuilt.controllers).toHaveLength(0);
    expect(rebuilt.attempts[0].report.deployment.controller).toEqual(d.controller);
    expect(replayMission(rebuilt.attempts[0].report).comparison).toBe('exact');
  });

  it('detects stale tabs and keeps atomic, exportable pending changes until explicit reload or quota retry', async () => {
    const db = new MemoryStore(), a = await shelf(db), b = await shelf(db);
    await a.saveRobot(design);
    const valid = db.record;
    await expect(b.saveFlight('Unsaved flight',flight(),flightId)).rejects.toThrow(/another tab/i);
    expect(b.data.attempts).toHaveLength(0);
    expect(db.record).toBe(valid);
    expect(parseLibrary(b.export(true)).attempts).toHaveLength(1);
    await expect(b.reload()).rejects.toThrow(/explicitly discard/);
    await b.reload(true); expect(b.data.robots[0].blueprint).toEqual(design);
    db.quota = true;
    await expect(b.saveFlight('Quota',flight(),flightId)).rejects.toThrow(/quota/i);
    expect(b.snapshot().pending).toBe(true);
    expect(db.record).toBe(valid);
    db.quota = false; await b.retry();
    expect((await shelf(db)).data.attempts.map(r=>r.id)).toEqual([flightId]);
  });

  it('preserves corrupt storage and recovers blocked storage without replacing preexisting data', async () => {
    const db = new MemoryStore();
    db.record = {revision:1,json:'broken'};
    const lib = await shelf(db);
    expect(lib.snapshot().warning).toContain('damaged');
    await expect(lib.saveRobot(design)).rejects.toThrow(/unsaved/i);
    expect(await db.read()).toEqual({revision:1,json:'broken'});
    expect(parseLibrary(lib.export(true)).robots[0].blueprint).toEqual(design);
    await expect(lib.retry()).rejects.toThrow(/stored data/i);
    db.record = null; db.denied = true;
    const unavailable = await shelf(db);
    await expect(unavailable.saveRobot(design)).rejects.toThrow(/denied/);
    db.denied = false; await unavailable.retry();
    expect(db.record).toBeTruthy();
  });

  it('awards a challenge only from its live runner, idempotently across reload and repeated completion', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const result = challenge();
    await expect(lib.saveAcademy(structuredClone(result))).rejects.toThrow(/finished local/);
    const id = await lib.saveAcademy(result);
    const opened = await shelf(db);
    expect(await opened.saveAcademy(challenge())).toBe(id);
    expect(opened.records()).toHaveLength(1);
    expect(opened.records()[0]).toMatchObject({eligible:1,investigation:{id,earned:true}});
    const attempt = opened.data.attempts[0].id;
    await expect(opened.deleteAttempt(attempt)).rejects.toThrow(/investigation/);
    const fresh = await shelf();
    const preview = fresh.previewImport(opened.export());
    expect(fresh.data.investigations).toHaveLength(0);
    expect(preview.data.investigations[0]).toMatchObject({origin:'imported',recordedOrigin:'local',earned:false});
    await fresh.adopt(preview,'reject');
    expect(fresh.records()).toHaveLength(0);
    expect(fresh.outcome(id).reports[0]).toEqual(opened.outcome(id).reports[0]);
    await expect(fresh.saveAcademy(fresh.outcome(id))).rejects.toThrow(/local/);
    expect(replayMission(fresh.outcome(id).reports[0]).comparison).toBe('exact');
    expect(fresh.data.investigations[0].earned).toBe(false);
  });

  it('merges explicitly with stable remapped links and preserves valid selections on stale, corrupt, or failed adoption', async () => {
    const a = await shelf(), db = new MemoryStore(), b = await shelf(db);
    await a.saveFlight('A',flight(),flightId);
    await b.saveRobot(validateBlueprint({...design,name:'Receiver'}));
    const firstPreview = b.previewImport(a.export());
    expect(firstPreview.conflicts).toContain('Robot ' + design.id);
    await expect(b.adopt(firstPreview,'reject')).rejects.toThrow(/conflicting/i);
    await b.selectRobot(design.id);
    await expect(b.adopt(firstPreview,'keep-both')).rejects.toThrow(/stale/);
    const before = db.record, next = b.previewImport(a.export());
    db.quota = true; await expect(b.adopt(next,'keep-both')).rejects.toThrow(/quota/i);
    expect(db.record).toBe(before);
    expect(b.data.robots).toHaveLength(1); expect(b.data.selectedRobotId).toBe(design.id);
    db.quota = false; await b.retry();
    const adopted = b.data.attempts[0];
    expect(adopted.robotId).not.toBe(design.id);
    expect(adopted.report).toEqual(flight());
    expect((await shelf(db)).data.attempts[0]).toEqual(adopted);
    await b.adopt(b.previewImport(a.export()),'keep-both');
    expect(b.data.robots).toHaveLength(2); expect(b.data.attempts).toHaveLength(1);
    for (const corrupt of ['!',' '.repeat(LIBRARY_LIMITS.bytes+1),b.export().replace('navgenome-personal-garage','unknown')]) {
      expect(()=>b.previewImport(corrupt)).toThrow();
    }
    const broken = JSON.parse(b.export()); broken.attempts[0].revision = 2;
    expect(()=>b.previewImport(JSON.stringify(broken))).toThrow(/index/);
    expect(b.data.selectedRobotId).toBe(design.id);
    const older = b.previewImport(a.export()), newest = b.previewImport(a.export());
    await expect(b.adopt(older,'keep-both')).rejects.toThrow(/stale/);
    await expect(b.adopt(newest,'keep-both')).resolves.toBeUndefined();
  });

  it('ranks eligible alternative designs together under the frozen gate rules and keeps their separate measured flights', async () => {
    const db = new MemoryStore(), lib = await shelf(db);
    const design = createMissionPlan('narrow-passage').recommended;
    for (const motor of ['eco','sprint','balanced'] as const) {
      await lib.saveAcademy(challenge(validateBlueprint({...design,motor})));
    }
    const opened = await shelf(db);
    expect(opened.data.investigations).toHaveLength(3);
    expect(opened.data.attempts.map(a => a.report.summary.score)).toEqual([1242,1279,1265]);
    expect(opened.records()).toHaveLength(1);
    expect(opened.records()[0]).toMatchObject({eligible:3,attempt:{report:{deployment:{blueprint:{motor:'sprint'}},summary:{score:1279}}}});
  });

  it('refuses full collections without evicting saved controllers or robot revisions', async () => {
    const lib = await shelf();
    for (let i=0;i<LIBRARY_LIMITS.controllers;i++) await lib.saveController('Saved '+i,seedFile,'example');
    const original = lib.export();
    await expect(lib.saveController('Overflow',seedFile,'example')).rejects.toThrow(/6 controllers/);
    expect(lib.export()).toBe(original);
    for (let i=0;i<LIBRARY_LIMITS.robots-1;i++) await lib.saveRobot({...STARTERS[1],id:'scout-'+i});
    await expect(lib.saveRobot({...STARTERS[1],id:'scout-overflow'})).rejects.toThrow(/12 robots/);
    expect(lib.data.controllers).toHaveLength(6); expect(lib.data.robots).toHaveLength(12);
  });

  it('restores one bounded diagnostic bookmark per flight, preserving measurements and local credit on import and failed writes', async () => {
    const db = new MemoryStore(), lib = await shelf(db), report = flight();
    const id = await lib.saveAttempt('Observation',report,'imported');
    const before = lib.data.attempts[0].report;
    await lib.bookmarkAttempt(id,1);
    expect(lib.data.attempts[0].report).toBe(before);
    for (const value of [0,-1,.5,NaN,report.measurements.steps+1]) {
      await expect(lib.bookmarkAttempt(id,value)).rejects.toThrow(/tick/);
    }
    db.quota = true;
    await expect(lib.bookmarkAttempt(id,report.measurements.steps)).rejects.toThrow(/quota/i);
    expect((await shelf(db)).data.attempts[0].bookmarkTick).toBe(1);
    db.quota = false; await lib.retry();
    const incoming = lib.export(), fresh = await shelf();
    await fresh.adopt(fresh.previewImport(incoming),'reject');
    expect(fresh.data.attempts[0]).toMatchObject({id,report,bookmarkTick:report.measurements.steps,origin:'imported'});
    expect(fresh.records()).toEqual([]);
    const forged = JSON.parse(incoming);
    forged.attempts[0].bookmarkTick++;
    expect(()=>fresh.previewImport(JSON.stringify(forged))).toThrow(/tick/);
    await fresh.bookmarkAttempt(id,null);
    expect(parseLibrary(fresh.export()).attempts[0]).not.toHaveProperty('bookmarkTick');
  });
});
