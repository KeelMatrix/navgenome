import { academyEarned, activityKind, isLiveAcademyOutcome, validateAcademyOutcome, type LiveAcademyOutcome } from '../academy/Academy';
import { cloneBlueprint, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, validateTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { compareEvidenceVersions, MAX_MISSION_REPORT_BYTES, missionRecordGroup, validateMissionReport } from '../missions/Evidence';
import type { MissionReport } from '../missions/MissionRunner';
import { IndexedGarageStore, type LibraryStore } from './LibraryStore';
import { editableCopy, mergeLibrary } from './LibraryMerge';
import { checkedBookmark, checkItemSize, displayName, emptyData, freezeTree, investigationOutcome, parseLibrary,
  physicalIdentity, readOrigin, same, serializeLibrary, validId,
  type Investigation, type LibraryData, type Origin, type SavedAttempt, type Workflow } from './LibraryData';
export * from './LibraryData';

interface View { data: LibraryData; ready: boolean; saving: boolean; pending: boolean; warning: string | null }
interface Pending { data: LibraryData; json: string; academy?: { source: LiveAcademyOutcome; id: string } }
export interface ImportPreview { data: LibraryData; conflicts: string[]; revision: number }
type RobotLink = {robotId:string;revision:number};
const message = (e:unknown) => e instanceof Error ? e.message : String(e);
const newId = () => crypto.randomUUID();

/** Register a detached physical configuration. Attaching a past flight never changes an existing card's current design. */
function designLink(data: LibraryData, bp: Blueprint, edit: boolean): RobotLink {
  const i = data.robots.findIndex(r => r.id === bp.id);
  if (i === -1) {
    data.robots.push({id:bp.id,aliases:[],blueprint:bp,currentRevision:1,revisions:[bp],archived:false});
    return {robotId:bp.id,revision:1};
  }
  const row = data.robots[i];
  const physical = physicalIdentity(bp);
  let revision = row.revisions.findIndex(old => physicalIdentity(old) === physical) + 1;
  const revisions = revision ? row.revisions : [...row.revisions,bp];
  if (!revision) revision = revisions.length;
  data.robots[i] = edit ? {...row,revisions,blueprint:bp,currentRevision:revision,archived:false} : {...row,revisions};
  return {robotId:bp.id,revision};
}
function pin(data:LibraryData, name:string, value:MissionReport, origin:Origin, workflow:Workflow, id?:string): string {
  checkItemSize(value,MAX_MISSION_REPORT_BYTES,'Attempt');
  const report = validateMissionReport(value);
  const title = displayName(name);
  const prior = id ? data.attempts.find(a => a.id === id) :
    data.attempts.find(a => a.origin === origin && a.workflow === workflow && same(a.report,report));
  if (prior) {
    if (prior.origin !== origin || prior.workflow !== workflow || !same(prior.report,report)) throw new Error('Attempt ID belongs to different evidence.');
    return prior.id;
  }
  const used = id ?? newId();
  data.attempts.push({id:used,name:title,origin,recordedOrigin:origin,workflow,report,...designLink(data,report.deployment.blueprint,false)});
  return used;
}

function selectMeasuredRobot(data:LibraryData, attemptId:string) {
  const run = data.attempts.find(a => a.id === attemptId)!;
  const i = data.robots.findIndex(r => r.id === run.robotId);
  const robot = data.robots[i];
  if (robot.archived) return;
  data.robots[i] = {...robot, blueprint:run.report.deployment.blueprint, currentRevision:run.revision};
  data.selectedRobotId = robot.id;
}

export class PersonalLibrary {
  private view: View = {data:freezeTree(emptyData()),ready:false,saving:false,pending:false,warning:null};
  private revision = 0;
  private baseJson: string | null = null;
  private reading: Promise<void> | null = null;
  private readError = '';
  private unsaved: Pending | null = null;
  private readonly listeners = new Set<()=>void>();
  private preview: {value:ImportPreview;base:LibraryData;merged:LibraryData} | null = null;
  constructor(private readonly store:LibraryStore = new IndexedGarageStore()) {}
  get data() { return this.view.data; }
  readonly snapshot = () => this.view;
  readonly subscribe = (listener:()=>void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch:Partial<View>) {
    this.view = Object.freeze({...this.view,...patch});
    for (const listener of this.listeners) listener();
  }
  load():Promise<void> {
    if (this.view.ready) return Promise.resolve();
    return this.reading ?? this.reload();
  }
  async reload(discardPending = false):Promise<void> {
    if (this.view.saving) throw new Error('Wait for the current Garage save.');
    if (this.reading) return this.reading;
    if (this.unsaved && !discardPending) throw new Error('Export pending work or explicitly discard it before reloading.');
    this.update({ready:false});
    const read = async () => {
      try {
        const stored = await this.store.read();
        if (stored && (!Number.isSafeInteger(stored.revision) || stored.revision < 1 || typeof stored.json !== 'string')) throw new Error('Unreadable stored Garage revision.');
        const data = stored ? parseLibrary(stored.json) : freezeTree(emptyData());
        this.revision = stored?.revision ?? 0;
        this.baseJson = stored?.json ?? null;
        this.unsaved = null; this.readError = '';
        this.update({data,ready:true,pending:false,warning:null});
      } catch (e) {
        this.readError = 'Personal Garage storage unavailable or damaged. Stored data was preserved. ' + message(e);
        this.update({ready:true,warning:this.readError});
      }
    };
    this.reading = read();
    try { await this.reading; } finally { this.reading = null; }
  }
  private async commit(candidate: Pending) {
    this.update({saving:true});
    try {
      if (this.readError) throw new Error(this.readError);
      await this.store.commit(this.revision,{revision:this.revision+1,json:candidate.json},this.baseJson);
      this.revision++;
      this.baseJson = candidate.json;
      this.unsaved = null;
      this.update({data:candidate.data,pending:false,saving:false,warning:null});
    } catch (e) {
      this.unsaved = candidate;
      const warning = 'Unsaved Garage changes. Export pending work or retry. ' + message(e);
      this.update({pending:true,saving:false,warning});
      throw new Error(warning);
    }
  }
  private writable() {
    if (!this.view.ready || this.view.saving) throw new Error('Wait for the current Garage operation.');
    if (this.unsaved) throw new Error('Recover or export the pending Garage changes before making another save.');
  }
  private async change<T>(operation:(data:LibraryData)=>T, source?:LiveAcademyOutcome):Promise<T> {
    this.writable();
    const data = editableCopy(this.data);
    const result = operation(data);
    const json = serializeLibrary(data);
    const academy = source && typeof result === 'string' ? { source, id:result } : undefined;
    await this.commit({data:freezeTree(data),json,academy});
    return result;
  }
  async retry():Promise<void> {
    if (!this.unsaved) return;
    if (this.view.saving || !this.view.ready) throw new Error('Wait for the current Garage operation.');
    this.update({saving:true});
    try {
      if (this.readError) {
        const stored = await this.store.read();
        if (stored !== null) throw new Error('Stored data exists. Export pending work, then reload the saved Garage.');
        this.readError = '';
      }
      await this.commit(this.unsaved);
    } finally { if (this.view.saving) this.update({saving:false}); }
  }
  export(pending = false):string {
    if (pending && this.unsaved) return this.unsaved.json;
    return serializeLibrary(this.data);
  }
  saveRobot(value:Blueprint) {
    return this.change(data => {
      const bp = validateBlueprint(value);
      designLink(data,bp,true); data.selectedRobotId = bp.id; return bp.id;
    });
  }
  selectRobot(id:string) {
    return this.change(data => {
      if (!data.robots.some(r => r.id === id && !r.archived)) throw new Error('Choose an active robot card.');
      data.selectedRobotId = id;
    });
  }
  cloneRobot(id:string) {
    return this.change(data => {
      const old = data.robots.find(r => r.id === id);
      if (!old) throw new Error('Robot card is missing.');
      const bp = cloneBlueprint(old.blueprint);
      designLink(data,bp,true); data.selectedRobotId = bp.id; return bp.id;
    });
  }
  deleteRobot(id:string) {
    return this.change(data => {
      const old = data.robots.find(r => r.id === id);
      if (!old) throw new Error('Robot card is missing.');
      if (data.attempts.some(r => r.robotId === id) || data.controllers.some(r => r.robotId === id)) {
        data.robots[data.robots.indexOf(old)] = {...old,archived:true};
      } else data.robots = data.robots.filter(r => r.id !== id);
      if (data.selectedRobotId === id) data.selectedRobotId = data.robots.find(r => !r.archived)?.id ?? null;
    });
  }
  saveController(name:string,value:TrainingArtifact,source:Origin) {
    return this.change(data => {
      checkItemSize(value,MAX_TRAINING_ARTIFACT_BYTES,'Trained controller');
      const artifact = validateTrainingArtifact(value), origin = readOrigin(source), title = displayName(name);
      const existing = data.controllers.find(r => r.name === title && r.origin === origin && same(r.artifact,artifact));
      if (existing) return existing.id;
      const id = newId();
      data.controllers.push({id,name:title,origin,recordedOrigin:origin,artifact,...designLink(data,artifact.plan.blueprint,false)});
      return id;
    });
  }
  deleteController(id:string) { return this.change(data => { data.controllers = data.controllers.filter(r => r.id !== id); }); }
  renameController(id:string,name:string) {
    return this.change(data => {
      const i = data.controllers.findIndex(r => r.id === id);
      if (i < 0) throw new Error('Controller is missing.');
      data.controllers[i] = {...data.controllers[i],name:displayName(name)};
    });
  }
  saveFlight(name:string,report:MissionReport,attemptId:string) {
    return this.change(data => {
      if (!/^[a-f0-9]{32}$/.test(attemptId)) throw new Error('Expected the completed campaign flight identifier.');
      const alreadySaved = data.attempts.some(a => a.id === attemptId);
      const id = pin(data,name,report,'local','mission',attemptId);
      // A new debrief save adopts the flown revision. Repeated save events
      // must leave any subsequent design edits or archive operations intact.
      if (!alreadySaved) selectMeasuredRobot(data,id);
      return id;
    });
  }
  saveAttempt(name:string,report:MissionReport,origin:Origin) {
    return this.change(data => pin(data,name,report,readOrigin(origin),'pin'));
  }
  bookmarkAttempt(id:string,tick:number|null) {
    return this.change(data => {
      const i = data.attempts.findIndex(a => a.id === id);
      if (i < 0) throw new Error('Pinned flight is missing.');
      const row = {...data.attempts[i]};
      if (tick === null) delete row.bookmarkTick;
      else row.bookmarkTick = checkedBookmark(tick,row.report);
      data.attempts[i] = row;
    });
  }
  deleteAttempt(id:string) {
    return this.change(data => {
      if (data.investigations.some(r => r.attemptIds.includes(id))) throw new Error('This attempt supports a saved investigation. Remove the investigation first.');
      data.attempts = data.attempts.filter(r => r.id !== id);
    });
  }
  async saveAcademy(value:LiveAcademyOutcome) {
    if (!isLiveAcademyOutcome(value)) throw new Error('Only a finished local Academy experiment can record progress.');
    const previous = this.unsaved?.academy;
    if (previous?.source === value) {
      await this.retry();
      return previous.id;
    }
    return this.storeInvestigation(value, 'local', value);
  }
  importAcademy(value:unknown) {
    return this.storeInvestigation(value, 'imported');
  }
  private storeInvestigation(value:unknown, origin:'local'|'imported', source?:LiveAcademyOutcome) {
    return this.change(data => {
      const outcome = validateAcademyOutcome(value);
      const {activity,rulesVersion,labels,mutationSeed,reports} = outcome;
      const attemptIds = reports.map((report,i) => pin(data,labels[i],report,origin,'academy'));
      const existing = data.investigations.find(r => r.origin === origin && r.activity === activity && r.rulesVersion === rulesVersion
        && r.mutationSeed === mutationSeed && same(r.attemptIds,attemptIds) && same(r.labels,labels));
      if (existing) return existing.id;
      const id = newId();
      data.investigations.push({id,activity,rulesVersion,labels:[...labels],attemptIds,mutationSeed,origin,recordedOrigin:origin,earned:origin === 'local' && academyEarned(outcome)});
      if (origin === 'local') selectMeasuredRobot(data,attemptIds[attemptIds.length - 1]);
      return id;
    },source);
  }
  outcome(id:string) {
    const row = this.data.investigations.find(r => r.id === validId(id));
    if (!row) throw new Error('Investigation is missing.');
    return investigationOutcome(this.data,row);
  }
  savedComparison(id:string) {
    const index = this.data.investigations.findIndex(row => row.id === validId(id));
    const row = this.data.investigations[index];
    if (!row) throw new Error('Saved comparison is missing.');
    const previous = row.origin === 'local' ? this.data.investigations.slice(0,index).reverse()
      .find(other => other.origin === 'local' && other.activity === row.activity) : undefined;
    return {outcome:investigationOutcome(this.data,row),origin:row.origin,
      previous:previous && investigationOutcome(this.data,previous)};
  }
  deleteInvestigation(id:string) { return this.change(data => { data.investigations = data.investigations.filter(r => r.id !== id); }); }
  records() {
    const best = new Map<string,{investigation:Investigation;attempt:SavedAttempt;eligible:number}>();
    for (const investigation of this.data.investigations) {
      if (!investigation.earned || investigation.origin !== 'local' || activityKind(investigation.activity) !== 'challenge') continue;
      const attempt = this.data.attempts.find(r => r.id === investigation.attemptIds[0])!;
      const report = attempt.report;
      if (compareEvidenceVersions(report,report).status !== 'current' || report.status !== 'completed'
        || report.deployment.mode !== 'autonomous' || report.summary.score === null) continue;
      const group = investigation.activity + '/' + investigation.rulesVersion + '/' + missionRecordGroup(report);
      const prior = best.get(group);
      if (!prior || report.summary.score > prior.attempt.report.summary.score!) {
        best.set(group,{investigation,attempt,eligible:(prior?.eligible ?? 0) + 1});
      } else prior.eligible++;
    }
    return [...best.values()];
  }
  previewImport(text:string):ImportPreview {
    this.writable();
    const incoming = parseLibrary(text);
    const {data:merged,conflicts} = mergeLibrary(this.data,incoming);
    serializeLibrary(merged); // Include the receiver's byte/count limits in the preview.
    const preview = freezeTree({data:mergeLibrary(emptyData(),incoming).data,conflicts,revision:this.revision});
    this.preview = {value:preview,base:this.data,merged:freezeTree(merged)};
    return preview;
  }
  async adopt(preview:ImportPreview, resolve:'reject'|'keep-both') {
    this.writable();
    const prepared = this.preview;
    if (!prepared || prepared.value !== preview || prepared.base !== this.data || preview.revision !== this.revision) throw new Error('This import preview is stale. Preview the file again.');
    if (resolve !== 'reject' && resolve !== 'keep-both') throw new Error('Choose how to resolve imported identities.');
    if (preview.conflicts.length && resolve !== 'keep-both') throw new Error('Conflicting IDs. Choose Keep both to give incoming records distinct IDs.');
    await this.commit({data:prepared.merged,json:serializeLibrary(prepared.merged)});
    this.preview = null;
  }
}
