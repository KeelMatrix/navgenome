import { describe, expect, it } from 'vitest';
import { ReactiveController } from '../controllers/ReactiveController';
import { STARTERS } from '../garage/Blueprint';
import { CAMPAIGN_KEY, CampaignSession, parseCampaign } from '../missions/CampaignStorage';
import { MissionRunner, freezeDeployment } from '../missions/MissionRunner';
import { createMissionPlan } from '../missions/Plan';

class MemoryStorage {
  values = new Map<string, string>();
  full = false;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.full) throw new Error('Quota exceeded'); this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
const locks = { async request(_name: string, write: () => void) { write(); } };
const mission = createMissionPlan('first-response');
const frozen = freezeDeployment(mission, mission.recommended);
const successful = () => new MissionRunner(frozen).finish();

describe('local campaign persistence', () => {
  it('retains selected design, seed, progress, distinct pinned runs and best through bounded history rotation', async () => {
    const options = { storage: new MemoryStorage(), tab: new MemoryStorage(), locks };
    const session = new CampaignSession(undefined, options);
    session.select('unfamiliar-territory', 0, STARTERS[1]);
    const report = successful();
    const a = session.record(report);
    const b = session.record(report);
    expect(a).not.toBe(b);
    for (let i = 0; i < 12; i++) session.record(report);
    expect(session.data.slots).toEqual([a, b]);
    expect(session.data.attempts).toHaveLength(6);
    session.pin(0, b);
    expect(session.data.slots).toEqual([b, a]);
    await session.flush();
    expect(session.warning).toBeNull();
    const reload = new CampaignSession(undefined, options);
    expect(reload.data.completed).toEqual(['first-response']);
    expect(reload.data.best['first-response']).toBe(a);
    expect(reload.data).toEqual(session.data);
    expect(reload.data.selectedMission).toBe('unfamiliar-territory');
    expect(reload.data.seed).toBe(0);
    expect(reload.data.selectedDesign).toEqual(STARTERS[1]);
    const corrupt = structuredClone(reload.data);
    corrupt.completed.push('power-outage');
    expect(() => parseCampaign(JSON.stringify(corrupt))).toThrow(/progress/);
  });

  it('preserves previous stored bytes on quota errors, corrupt records and stale writes', async () => {
    const options = { storage: new MemoryStorage(), tab: new MemoryStorage(), locks };
    const first = new CampaignSession(undefined, options);
    const stale = new CampaignSession(undefined, options);
    first.record(successful());
    await first.flush();
    const saved = options.storage.getItem(CAMPAIGN_KEY);
    stale.select('power-outage', 42, STARTERS[2]);
    await stale.flush();
    expect(stale.warning).toContain('Another tab');
    expect(parseCampaign(stale.export()).selectedMission).toBe('power-outage');
    options.storage.full = true;
    first.select('supply-run', 0, STARTERS[0]);
    await first.flush();
    expect(first.warning).toContain('Quota');
    expect(options.storage.getItem(CAMPAIGN_KEY)).toBe(saved);
    options.storage.full = false;
    options.storage.setItem(CAMPAIGN_KEY, 'bad data');
    const corrupt = new CampaignSession(undefined, options);
    expect(corrupt.warning).toContain('In-memory only');
    corrupt.record(successful());
    await corrupt.flush();
    expect(options.storage.getItem(CAMPAIGN_KEY)).toBe('bad data');
  });

  it('keeps progress exportable when storage access or cross-tab locking is unavailable', async () => {
    const storage = { getItem() { throw new Error('Storage denied'); }, setItem() { throw new Error('Storage denied'); } };
    for (const opts of [{ storage, locks }, { storage: new MemoryStorage(), locks: null }]) {
      const session = new CampaignSession(undefined, { ...opts, tab: new MemoryStorage() });
      session.record(successful());
      await session.flush();
      expect(session.warning).toContain('In-memory only');
      expect(parseCampaign(session.export()).completed).toContain('first-response');
    }
  });

  it('tracks tab-scoped interruption and does not award cancelled or Practice flights', async () => {
    const options = { storage: new MemoryStorage(), tab: new MemoryStorage(), locks };
    const session = new CampaignSession(undefined, options);
    session.begin(frozen);
    expect(new CampaignSession(undefined, options).interrupted).toEqual(frozen);
    expect(new CampaignSession(undefined, { ...options, tab: new MemoryStorage() }).interrupted).toBeNull();
    const cancelled = new MissionRunner(frozen);
    cancelled.advance(4);
    cancelled.stop('cancelled');
    const id = session.record(cancelled.report());
    expect(() => session.pin(1, id)).toThrow(/finished/);
    const manual = new MissionRunner(freezeDeployment(mission, mission.recommended, { kind: 'manual', policySeed: 0 }));
    // Feed the same successful wheels through the public Practice input path.
    const driver = new ReactiveController();
    driver.reset(frozen.robot);
    while (manual.status === 'running') manual.advance(1, driver.act(manual.snapshot().observation));
    const practice = manual.report();
    expect(practice.status).toBe('completed');
    expect(practice.summary.score).toBeNull();
    session.record(practice);
    await session.flush();
    expect(session.data.completed).toEqual([]);
    expect(new CampaignSession(undefined, options).interrupted).toBeNull();
  });

  it('keeps a pending marker until commit and prevents old writes clearing an identical later deployment', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const options = { storage: new MemoryStorage(), tab: new MemoryStorage(), locks: {
      async request(_name: string, write: () => void) { await gate; write(); },
    } };
    const session = new CampaignSession(undefined, options);
    session.begin(frozen);
    const id = session.record(successful());
    expect(new CampaignSession(undefined, options).interrupted).toEqual(frozen);
    expect(options.storage.getItem(CAMPAIGN_KEY)).toBeNull();
    session.begin(frozen);
    release();
    await session.flush();
    const reloaded = new CampaignSession(undefined, options);
    expect(reloaded.data.attempts[0].id).toBe(id);
    expect(reloaded.interrupted).toEqual(frozen);
    session.record(successful());
    await session.flush();
    expect(new CampaignSession(undefined, options).interrupted).toBeNull();
  });

  it('preserves a quota-blocked flight marker until a later write durably retains the report', async () => {
    const options = { storage: new MemoryStorage(), tab: new MemoryStorage(), locks };
    const session = new CampaignSession(undefined, options);
    options.storage.full = true;
    session.begin(frozen);
    session.record(successful());
    await session.flush();
    expect(session.warning).toContain('Quota');
    expect(new CampaignSession(undefined, options).interrupted).toEqual(frozen);
    options.storage.full = false;
    session.select('first-response', 42, mission.recommended);
    await session.flush();
    const reloaded = new CampaignSession(undefined, options);
    expect(reloaded.data.completed).toEqual(['first-response']);
    expect(reloaded.interrupted).toBeNull();
  });
});
