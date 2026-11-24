import { validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { validateMissionReport } from './Evidence';
import { validateDeployment, type FrozenDeployment, type MissionReport } from './MissionRunner';
import { MISSION_IDS, type MissionId } from './Plan';

export const CAMPAIGN_KEY = 'navgenome.rescue-campaign.v1';
const FLIGHT_KEY = 'navgenome.rescue-flight.v1';
const RECENT_LIMIT = 4;
// Four recent attempts, two pinned attempts, and one autonomous best per assignment.
const ATTEMPT_LIMIT = RECENT_LIMIT + 2 + MISSION_IDS.length;
export const MAX_CAMPAIGN_BYTES = 4 * 1024 * 1024;
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;
type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type LockAccess = {request(name: string, write: () => void): Promise<void>};
interface StorageOptions { storage?: StorageAccess; tab?: TabStorage; locks?: LockAccess | null }
export interface CampaignAttempt { id: string; report: MissionReport }
export interface CampaignData {
  format: 'navgenome-rescue-campaign'; version: 1;
  selectedDesign: Blueprint | null; selectedMission: MissionId; seed: number;
  attempts: CampaignAttempt[]; slots: [string | null, string | null];
  completed: MissionId[]; best: Partial<Record<MissionId, string>>;
}

function initial(): CampaignData {
  return { format: 'navgenome-rescue-campaign', version: 1, selectedDesign: null, selectedMission: 'first-response',
    seed: 42, attempts: [], slots: [null, null], completed: [], best: {} };
}
function isMission(value: unknown): value is MissionId { return MISSION_IDS.includes(value as MissionId); }
function isSeed(value: unknown): value is number { return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff; }
function validId(value: unknown): value is string { return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value); }
function newAttemptId(): string { return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''); }
function measured(report: MissionReport): boolean { return report.status === 'completed' || report.status === 'failed'; }
function withinCap(raw: string): boolean { return raw.length <= MAX_CAMPAIGN_BYTES && new TextEncoder().encode(raw).length <= MAX_CAMPAIGN_BYTES; }
function bestAttempts(attempts: CampaignAttempt[]) {
  const best: Partial<Record<MissionId, CampaignAttempt>> = {};
  for (const entry of attempts) {
    const { deployment, status, summary } = entry.report;
    if (deployment.mode !== 'autonomous' || status !== 'completed' || summary.score === null) continue;
    const previous = best[deployment.plan.id];
    if (!previous || summary.score > previous.report.summary.score!) best[deployment.plan.id] = entry;
  }
  return Object.fromEntries(Object.entries(best).map(([mission, entry]) => [mission, entry.id])) as CampaignData['best'];
}
function completed(best: CampaignData['best']) { return MISSION_IDS.filter(id => best[id] !== undefined); }

export function parseCampaign(raw: string): CampaignData {
  if (!withinCap(raw)) throw new Error('Campaign exceeds the 4 MiB storage limit.');
  const data = JSON.parse(raw) as CampaignData;
  if (!data || data.format !== 'navgenome-rescue-campaign' || data.version !== 1 || !isMission(data.selectedMission) || !isSeed(data.seed)
    || !Array.isArray(data.attempts) || data.attempts.length > ATTEMPT_LIMIT) throw new Error('Unrecognized campaign record.');
  const attempts: CampaignAttempt[] = [];
  const ids = new Set<string>();
  for (const entry of data.attempts) {
    if (!entry || !validId(entry.id) || ids.has(entry.id)) throw new Error('Invalid campaign attempt ID.');
    ids.add(entry.id);
    attempts.push({ id: entry.id, report: validateMissionReport(entry.report) });
  }
  const slots = data.slots;
  if (!Array.isArray(slots) || slots.length !== 2 || (slots[0] !== null && slots[0] === slots[1])
    || slots.some(id => id !== null && !attempts.some(entry => entry.id === id && measured(entry.report)))) throw new Error('Invalid comparison selection.');
  const best = bestAttempts(attempts);
  const assignments = completed(best);
  if (!data.best || Object.keys(data.best).length !== assignments.length || assignments.some(id => data.best[id] !== best[id])
    || JSON.stringify(data.completed) !== JSON.stringify(assignments)) throw new Error('Campaign progress disagrees with its retained successful attempts.');
  return { format: data.format, version: 1, selectedMission: data.selectedMission, seed: data.seed,
    selectedDesign: data.selectedDesign === null ? null : validateBlueprint(data.selectedDesign),
    attempts, best, completed: assignments, slots };
}

/** Each revision is written under an origin-wide Web Lock. A stale tab keeps its own
 * exportable session and leaves the newer stored record intact. */
export class CampaignSession {
  data: CampaignData = initial();
  warning: string | null = null;
  interrupted: FrozenDeployment | null = null;
  private base: string | null = null;
  private storage?: StorageAccess;
  private locks?: LockAccess;
  private tab?: TabStorage;
  private writes = Promise.resolve();
  private blocked = false;
  private flightWarning: string | null = null;
  private activeFlight: { id: string; marker: string } | null = null;
  private pendingMarker: string | null = null;
  private interruptedMarker: string | null = null;

  constructor(private readonly onChange?: () => void, options: StorageOptions = {}) {
    try {
      this.storage = options.storage ?? window.localStorage;
      this.base = this.storage.getItem(CAMPAIGN_KEY);
      if (this.base !== null) this.data = parseCampaign(this.base);
      this.locks = (options.locks === undefined ? globalThis.navigator?.locks : options.locks) ?? undefined;
      if (!this.locks) throw new Error('This browser cannot coordinate campaign writes across tabs.');
    } catch (error) {
      this.blocked = true;
      this.warning = 'In-memory only. Existing saved progress is preserved. Export this campaign before leaving. ' + (error instanceof Error ? error.message : '');
    }
    try {
      this.tab = options.tab ?? window.sessionStorage;
      const raw = this.tab.getItem(FLIGHT_KEY);
      if (raw !== null) {
        if (raw.length > 512 * 1024) throw new Error();
        const marker = JSON.parse(raw);
        if (!validId(marker?.id)) throw new Error();
        const deployment = validateDeployment(marker.deployment);
        if (this.data.attempts.some(entry => entry.id === marker.id)) this.clearMarker(raw);
        else {
          this.interrupted = deployment;
          this.interruptedMarker = raw;
        }
      }
    } catch {
      this.flightWarning = 'The interruption marker is unavailable. Export completed attempts before closing this tab.';
      this.warning ??= this.flightWarning;
    }
  }

  private persist(): void {
    if (this.blocked) return;
    const raw = this.export();
    const marker = this.pendingMarker;
    this.writes = this.writes.then(async () => {
      if (this.blocked) return;
      try {
        if (!withinCap(raw)) throw new Error('Campaign exceeds the local byte limit.');
        await this.locks!.request(CAMPAIGN_KEY, () => {
          if (this.storage!.getItem(CAMPAIGN_KEY) !== this.base) {
            this.blocked = true;
            throw new Error('Another tab changed the saved campaign. Export this session, then reload to open the newer record.');
          }
          this.storage!.setItem(CAMPAIGN_KEY, raw);
          this.base = raw;
          if (marker !== null) this.clearMarker(marker);
        });
        this.warning = this.flightWarning;
      } catch (error) {
        this.warning = 'In-memory only. Previous saved progress is preserved. Export this campaign. ' + (error instanceof Error ? error.message : '');
      }
      this.onChange?.();
    });
  }

  select(mission: MissionId, seed: number, blueprint: Blueprint | null): void {
    if (!isMission(mission) || !isSeed(seed)) throw new Error('Choose a known assignment and an unsigned 32-bit seed.');
    this.data = { ...this.data, selectedMission: mission, seed, selectedDesign: blueprint === null ? null : validateBlueprint(blueprint) };
    this.persist();
  }

  begin(deployment: FrozenDeployment): void {
    const checked = validateDeployment(deployment);
    this.interrupted = null;
    this.interruptedMarker = null;
    const id = newAttemptId();
    const marker = JSON.stringify({ id, deployment: checked });
    this.activeFlight = { id, marker };
    try { this.tab?.setItem(FLIGHT_KEY, marker); }
    catch {
      this.flightWarning = 'Could not save the interruption marker. Keep this tab open to finish the flight.';
      this.warning ??= this.flightWarning;
    }
  }

  private clearMarker(expected: string): void {
    try {
      // A newer flight can start on the same scenario before an older write gets the lock.
      if (this.tab?.getItem(FLIGHT_KEY) === expected) this.tab.removeItem(FLIGHT_KEY);
      if (this.pendingMarker === expected) this.pendingMarker = null;
    }
    catch {
      this.flightWarning = 'Could not clear the tab interruption marker.';
      this.warning ??= this.flightWarning;
    }
  }

  clearInterrupted(): void {
    if (this.interruptedMarker !== null) this.clearMarker(this.interruptedMarker);
    this.interruptedMarker = null;
    this.interrupted = null;
  }

  record(value: MissionReport): string {
    const report = validateMissionReport(value);
    const id = this.activeFlight?.id ?? newAttemptId();
    const attempts = [...this.data.attempts, { id, report }];
    const best = bestAttempts(attempts);
    const slots: CampaignData['slots'] = [...this.data.slots];
    if (measured(report)) {
      const vacancy = slots.indexOf(null);
      if (vacancy >= 0) slots[vacancy] = id;
    }
    const kept = new Set([...slots, ...Object.values(best), ...attempts.slice(-RECENT_LIMIT).map(entry => entry.id)]);
    this.data = { ...this.data, attempts: attempts.filter(entry => kept.has(entry.id)), completed: completed(best), best, slots };
    if (this.activeFlight) {
      this.pendingMarker = this.activeFlight.marker;
      this.activeFlight = null;
    }
    this.persist();
    return id;
  }

  pin(slot: 0 | 1, id: string | null): void {
    if ((slot !== 0 && slot !== 1) || (id !== null && !this.data.attempts.some(entry => entry.id === id && measured(entry.report)))) throw new Error('Choose a finished attempt.');
    const slots: CampaignData['slots'] = [...this.data.slots];
    if (id !== null && slots[1 - slot] === id) slots[1 - slot] = slots[slot];
    slots[slot] = id;
    this.data = { ...this.data, slots };
    this.persist();
  }

  export(): string { return JSON.stringify(this.data); }
  flush(): Promise<void> { return this.writes; }
}
