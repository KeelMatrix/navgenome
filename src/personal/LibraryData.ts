import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { deriveDesign, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, validateTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { MAX_MISSION_REPORT_BYTES, validateMissionReport } from '../missions/Evidence';
import type { MissionReport } from '../missions/MissionRunner';
import { academyEarned, validateAcademyOutcome, type AcademyOutcome, type ActivityId } from '../academy/Academy';

export const LIBRARY_LIMITS = Object.freeze({
  bytes: 3 * 1024 * 1024, robots: 12, revisions: 12, controllers: 6, attempts: 40, investigations: 20, artifacts: 12,
});
export type Origin = 'local' | 'imported' | 'example';
export type Workflow = 'mission' | 'pin' | 'academy';
interface Provenance { origin: Origin; recordedOrigin: Origin }
export interface RobotCard {
  id: string; aliases: string[]; blueprint: Blueprint; revisions: Blueprint[]; currentRevision: number; archived: boolean;
}
interface Linked extends Provenance { id: string; name: string; robotId: string; revision: number }
export interface SavedController extends Linked { artifact: TrainingArtifact }
export interface SavedAttempt extends Linked { report: MissionReport; workflow: Workflow; bookmarkTick?: number }
export interface Investigation extends Provenance {
  id: string; activity: ActivityId; rulesVersion: 1; labels: string[]; attemptIds: string[]; mutationSeed: number | null; earned: boolean;
}
export interface LibraryData {
  selectedRobotId: string | null; robots: RobotCard[]; controllers: SavedController[]; attempts: SavedAttempt[]; investigations: Investigation[];
}
export const emptyData = (): LibraryData => ({selectedRobotId:null, robots:[], controllers:[], attempts:[], investigations:[]});
export function freezeTree<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}
export function physicalIdentity(blueprint: Blueprint): string { return canonical(deriveDesign(blueprint).robot); }
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
export function checkedBookmark(value:unknown, report:MissionReport): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > report.measurements.steps) {
    throw new Error('Choose a diagnostic tick inside the recorded flight.');
  }
  return value;
}
export const encodedBytes = (raw: string) => new TextEncoder().encode(raw).byteLength;
function bad(part: string): never { throw new Error('Invalid personal Garage ' + part + '.'); }
function fields(value: unknown, keys: string): Record<string, unknown> {
  const names = keys.split(' ');
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== names.length
    || !names.every(key => Object.hasOwn(value,key))) return bad('fields');
  return value as Record<string, unknown>;
}
export function validId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) return bad('identity');
  return value;
}
export function displayName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || /[\u0000-\u001f\u007f]/.test(value)) return bad('name (use 1–64 printable characters)');
  return value.trim();
}
function index(value: unknown, length: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= length) return bad('reference index');
  return value;
}
function list(value: unknown, max: number, name: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('Garage limit: ' + max + ' ' + name + '. Export and remove saved entries to make room.');
  return value;
}
export function readOrigin(value: unknown): Origin {
  if (value !== 'local' && value !== 'imported' && value !== 'example') return bad('evidence origin');
  return value;
}
function unique(rows: {id: string}[], label: string) {
  if (new Set(rows.map(row => row.id)).size !== rows.length) bad('duplicate ' + label + ' ID');
}
function size(raw: string, max: number, label: string) {
  if (raw.length > max || encodedBytes(raw) > max) throw new Error(label + ' exceeds ' + max / 1024 + ' KiB.');
}
export function checkItemSize(value: unknown, max: number, label: string) { size(JSON.stringify(value), max, label); }
export function checkCounts(data: LibraryData) {
  for (const key of ['robots','controllers','attempts','investigations'] as const) list(data[key], LIBRARY_LIMITS[key], key);
  for (const robot of data.robots) list(robot.revisions, LIBRARY_LIMITS.revisions, 'revisions per robot');
}
export function investigationOutcome(data: LibraryData, row: Investigation): AcademyOutcome {
  const reports = row.attemptIds.map(id => {
    const attempt = data.attempts.find(item => item.id === id);
    if (!attempt || attempt.workflow !== 'academy' || attempt.origin !== row.origin) return bad('investigation attempt link');
    return attempt.report;
  });
  return validateAcademyOutcome({activity:row.activity, rulesVersion:row.rulesVersion, labels:row.labels, mutationSeed:row.mutationSeed, reports});
}

/** Share trained provenance once on disk, even when several deployments carry the same exact file.
 * Existing standalone report formats are restored before calling the mission and training validators. */
export function serializeLibrary(data: LibraryData): string {
  checkCounts(data);
  const artifacts: TrainingArtifact[] = [];
  const pool = new Map<string,number>();
  const refs = new WeakMap<TrainingArtifact,number>();
  function reference(file: TrainingArtifact) {
    const cached = refs.get(file);
    if (cached !== undefined) return cached;
    const key = canonical(file);
    let n = pool.get(key);
    if (n === undefined) { n = artifacts.length; artifacts.push(file); pool.set(key,n); }
    refs.set(file,n);
    return n;
  }
  const controllers = data.controllers.map(({artifact,...entry}) => ({...entry, artifact:reference(artifact)}));
  const attempts = data.attempts.map(({ report, ...entry }) => {
    const { deployment } = report;
    if (deployment.controller.kind !== 'neural' || !deployment.controller.training) return {...entry,report,training:null};
    const { training, ...controller } = deployment.controller;
    return {...entry, training:reference(training), report:{...report,deployment:{...deployment,controller}}};
  });
  list(artifacts, LIBRARY_LIMITS.artifacts,'distinct trained artifacts');
  const raw = JSON.stringify({format:'navgenome-personal-garage',version:1,...data, artifacts, controllers, attempts});
  size(raw, LIBRARY_LIMITS.bytes, 'Personal Garage collection'); return raw;
}

export function parseLibrary(raw: string): LibraryData {
  size(raw, LIBRARY_LIMITS.bytes, 'Personal Garage collection');
  const f = fields(JSON.parse(raw),'format version selectedRobotId robots controllers attempts investigations artifacts');
  if (f.format !== 'navgenome-personal-garage' || f.version !== 1) return bad('format or version');
  const robotRows = list(f.robots,LIBRARY_LIMITS.robots,'robots');
  const controllerRows = list(f.controllers,LIBRARY_LIMITS.controllers,'controllers');
  const attemptRows = list(f.attempts,LIBRARY_LIMITS.attempts,'attempts');
  const investigationRows = list(f.investigations,LIBRARY_LIMITS.investigations,'investigations');
  const artifacts = list(f.artifacts,LIBRARY_LIMITS.artifacts,'distinct trained artifacts').map(value => {
    checkItemSize(value,MAX_TRAINING_ARTIFACT_BYTES,'Trained controller'); return validateTrainingArtifact(value);
  });
  const used = new Set<number>();
  function artifactRef(value: unknown) { const i = index(value, artifacts.length); used.add(i); return artifacts[i]; }
  const robots = robotRows.map(value => {
    const r = fields(value,'id aliases blueprint revisions archived currentRevision');
    const id = validId(r.id), blueprint = validateBlueprint(r.blueprint);
    const aliases = list(r.aliases,12,'prior imported robot identifiers').map(validId);
    if (aliases.includes(id) || new Set(aliases).size !== aliases.length) return bad('prior robot identifiers');
    const revisions = list(r.revisions,LIBRARY_LIMITS.revisions,'revisions per robot').map(validateBlueprint);
    if (typeof r.currentRevision !== 'number') return bad('current revision');
    const currentRevision = index(r.currentRevision - 1,revisions.length) + 1;
    if (r.id !== blueprint.id || revisions.some(b => b.id !== id) || typeof r.archived !== 'boolean'
      || new Set(revisions.map(physicalIdentity)).size !== revisions.length
      || physicalIdentity(blueprint) !== physicalIdentity(revisions[currentRevision - 1])) return bad('robot revisions');
    return {id,aliases,blueprint,revisions,archived:r.archived,currentRevision};
  });
  unique(robots,'robot');
  const selectedRobotId = f.selectedRobotId === null ? null : validId(f.selectedRobotId);
  if (selectedRobotId !== null && !robots.some(r => r.id === selectedRobotId && !r.archived)) return bad('selected robot');
  function link(r: Record<string,unknown>, bp: Blueprint): Linked {
    const robot = robots.find(b => b.id === r.robotId);
    if (!robot || typeof r.revision !== 'number' || (bp.id !== robot.id && !robot.aliases.includes(bp.id))) return bad('robot link');
    const revision = index(r.revision - 1, robot.revisions.length) + 1;
    if (physicalIdentity(bp) !== physicalIdentity(robot.revisions[revision - 1])) return bad('linked physical configuration');
    return {id:validId(r.id), name:displayName(r.name), robotId:robot.id, revision,
      origin:readOrigin(r.origin), recordedOrigin:readOrigin(r.recordedOrigin)};
  }
  const controllers = controllerRows.map(value => {
    const r = fields(value,'id name robotId revision origin recordedOrigin artifact');
    const artifact = artifactRef(r.artifact);
    return {...link(r,artifact.plan.blueprint),artifact};
  });
  unique(controllers,'controller');
  const attempts = attemptRows.map((value): SavedAttempt => {
    const bookmarked = typeof value === 'object' && value !== null && Object.hasOwn(value,'bookmarkTick');
    const r = fields(value,'id name robotId revision origin recordedOrigin report training workflow' + (bookmarked ? ' bookmarkTick' : ''));
    if (r.workflow !== 'mission' && r.workflow !== 'pin' && r.workflow !== 'academy') return bad('attempt workflow');
    const input = r.report as MissionReport | undefined;
    if (!input?.deployment?.controller || 'training' in input.deployment.controller) return bad('normalized attempt deployment');
    let expanded: unknown = input;
    if (r.training !== null) {
      if (input.deployment.controller.kind !== 'neural') return bad('trained deployment reference');
      expanded = {...input, deployment:{...input.deployment,controller:{...input.deployment.controller,training:artifactRef(r.training)}}};
    }
    checkItemSize(expanded,MAX_MISSION_REPORT_BYTES,'Attempt');
    const report = validateMissionReport(expanded);
    return {...link(r,report.deployment.blueprint), workflow:r.workflow, report,
      ...(bookmarked ? {bookmarkTick:checkedBookmark(r.bookmarkTick,report)} : {})};
  });
  unique(attempts,'attempt');
  if (used.size !== artifacts.length || new Set(artifacts.map(canonical)).size !== artifacts.length) return bad('unused or duplicate training artifact');
  const data: LibraryData = {selectedRobotId,robots,controllers,attempts,investigations:[]};
  data.investigations = investigationRows.map(value => {
    const r = fields(value,'id activity rulesVersion labels attemptIds mutationSeed origin recordedOrigin earned');
    const ids = list(r.attemptIds,3,'attempts per investigation').map(validId);
    const row = {id:validId(r.id), activity:r.activity as ActivityId, rulesVersion:r.rulesVersion as 1, labels:r.labels as string[],
      attemptIds:ids, mutationSeed:r.mutationSeed as number | null, origin:readOrigin(r.origin), recordedOrigin:readOrigin(r.recordedOrigin), earned:r.earned as boolean};
    const checked = investigationOutcome(data,row);
    if (row.earned !== (row.origin === 'local' && academyEarned(checked))) return bad('investigation completion');
    return row;
  });
  unique(data.investigations,'investigation');
  return freezeTree(data);
}
