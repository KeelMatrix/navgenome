import { MAX_TRAINING_ARTIFACT_BYTES, trainingCaseCount, validateTrainingArtifact,
  type EvaluationUse, type ReplaySelection, type TrainingArtifact } from './TrainingArtifact';
import { missionTaskIdentity, type TrainingPlan } from './TrainingPlan';
import type { MissionPlan } from '../missions/Plan';

const SHELF = 'navgenome.mission-trained-controller.v1';
const INSPECTED = 'navgenome.mission-evaluation-exposure.v1';
const MAX_IDENTITIES = 128;
const exposureWarning = 'Evaluation exposure could not be saved. This evaluation is exploratory.';
// Physical-task SHA-256 identities of the three published assessment layouts
// in docs/fixtures/mission-training-examples.json. Relabeling or reordering a
// published layout cannot turn it into an uninspected case.
const published = new Set([
  'dbdae9220ec3a134dbcf9b170e1da052abbdd776a4f9e1d622f94cc5e6298370',
  '014128abd5c95baeaba1c86d987bdabc9002ade27185d94209b77beaca0e284a',
  '274f12b02ff1d129b72c1366fdf1135d4b22afb7bf0b90c48136397a7d23895c',
]);
type Origin = 'local' | 'imported' | 'example';
interface Entry { artifact: TrainingArtifact; selection: ReplaySelection; origin: Origin }
interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }
interface Locks { request<T>(name: string, task: () => T): Promise<T> }
interface Options { storage?: Store; locks?: Locks | null }

function selectedCase(file: TrainingArtifact, selection: ReplaySelection): ReplaySelection {
  if (!selection || !['initial','champion','reference','evaluation'].includes(selection.group)
    || !Number.isInteger(selection.index) || selection.index < 0 || selection.index >= trainingCaseCount(file, selection.group)) {
    throw new Error('Select a measured case before retaining this controller.');
  }
  return { group: selection.group, index: selection.index };
}

function readEntry(raw: string): Entry {
  const limit = MAX_TRAINING_ARTIFACT_BYTES + 1024;
  if (raw.length > limit || new TextEncoder().encode(raw).length > limit) throw new Error('Retained training data exceeds its limit.');
  const value = JSON.parse(raw);
  if (value?.version !== 1 || Object.keys(value).length !== 4 || !['local', 'imported', 'example'].includes(value.origin)) throw new Error('Unrecognized training shelf.');
  const artifact = validateTrainingArtifact(value.artifact);
  return { artifact, selection: selectedCase(artifact, value.selection), origin: value.origin };
}

async function identityHashes(tasks: readonly MissionPlan[]) {
  return Promise.all(tasks.map(async scenario => {
    const bytes = new TextEncoder().encode(missionTaskIdentity(scenario));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }));
}

export class TrainingShelf {
  entry: Entry | null = null;
  warning: string | null = null;
  private storage?: Store;
  private locks?: Locks;
  private previous: string | null = null;
  private canSave = false;
  private viewed: Set<string> | null = new Set();
  private exposureWrites: Promise<unknown> = Promise.resolve();

  constructor(options: Options = {}) {
    try {
      this.storage = options.storage ?? globalThis.localStorage;
      this.locks = options.locks === undefined ? globalThis.navigator?.locks : options.locks ?? undefined;
      this.previous = this.storage.getItem(SHELF);
      if (this.previous !== null) this.entry = readEntry(this.previous);
      if (!this.locks) throw new Error('This browser cannot coordinate safe writes across tabs.');
      this.canSave = true;
    } catch (error) {
      this.warning = 'Local retention unavailable. Export the selected controller. ' + (error instanceof Error ? error.message : '');
    }
  }

  async save(value: TrainingArtifact, selection: ReplaySelection, origin: Origin): Promise<void> {
    if (!this.canSave || !this.storage || !this.locks) throw new Error(this.warning ?? 'Storage unavailable. Export the selected controller.');
    if (!['local', 'imported', 'example'].includes(origin)) throw new Error('Unknown controller origin.');
    const artifact = validateTrainingArtifact(value);
    const entry = { artifact, selection: selectedCase(artifact, selection), origin };
    const raw = JSON.stringify({ version: 1, ...entry });
    if (new TextEncoder().encode(raw).length > MAX_TRAINING_ARTIFACT_BYTES + 1024) throw new Error('Controller exceeds the local retention limit.');
    try {
      await this.locks.request(SHELF, () => {
        if (this.storage!.getItem(SHELF) !== this.previous) throw new Error('Another tab changed the retained controller. Export your work, then reload.');
        this.storage!.setItem(SHELF, raw);
        this.previous = raw;
        this.entry = entry;
        this.warning = null;
      });
    } catch (error) {
      this.warning = 'Could not retain this version. Export the controller. ' + (error instanceof Error ? error.message : '');
      throw new Error(this.warning);
    }
  }

  /** Called before exposing evaluation outcomes. Overlap on even one case makes suite reuse exploratory. */
  markInspected(plan: TrainingPlan): Promise<EvaluationUse> {
    return this.markTasksInspected(plan.evaluation);
  }

  markTasksInspected(tasks: readonly MissionPlan[]): Promise<EvaluationUse> {
    const result = this.exposureWrites.then(() => this.recordExposure(tasks));
    this.exposureWrites = result;
    return result;
  }

  private async recordExposure(tasks: readonly MissionPlan[]): Promise<EvaluationUse> {
    if (!tasks.length || !this.storage || !this.locks) return 'exploratory';
    try {
      if (tasks.length > MAX_IDENTITIES) this.viewed = null;
      const ids = this.viewed === null ? [] : await identityHashes(tasks);
      // Remember exposure even when this write fails. A subsequent successful
      // write includes the bounded page history under the same cross-tab lock.
      const viewed = this.viewed;
      const viewedBefore = !viewed || ids.some(id => viewed.has(id));
      if (viewed) {
        ids.forEach(id => viewed.add(id));
        if (viewed.size > MAX_IDENTITIES) this.viewed = null;
      }
      return await this.locks.request(INSPECTED, () => {
        const raw = this.storage!.getItem(INSPECTED);
        if (raw !== null && raw.length > 9000) throw new Error('Invalid evaluation history.');
        const ledger: unknown = raw === null ? [] : JSON.parse(raw);
        if (ledger === 'saturated') return 'exploratory';
        if (!Array.isArray(ledger) || ledger.length > MAX_IDENTITIES || ledger.some(v => typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v))) {
          throw new Error('Invalid evaluation history.');
        }
        const known = new Set<string>(ledger);
        const overlap = viewedBefore || ids.some(id => known.has(id) || published.has(id));
        this.viewed?.forEach(id => known.add(id));
        const saturated = this.viewed === null || known.size > MAX_IDENTITIES;
        this.storage!.setItem(INSPECTED, JSON.stringify(saturated ? 'saturated' : [...known]));
        if (this.warning === exposureWarning) this.warning = null;
        return overlap || saturated ? 'exploratory' : 'held-out';
      });
    } catch {
      this.warning = exposureWarning;
      return 'exploratory';
    }
  }
}
