import { describe, expect, it } from 'vitest';
import { cloneBlueprint, deriveDesign, parseBlueprint, STARTERS, validateBlueprint } from '../garage/Blueprint';
import { BLUEPRINT_LIMIT, BlueprintShelf, COLLECTION_BYTES } from '../garage/BlueprintStorage';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { validateRobot } from '../experiments/ExperimentStorage';

function memory() {
  let raw: string | null = null;
  return { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; } };
}
const lock = { request: async <T,>(_name: string, task: () => T) => task() };

describe('Garage blueprint v1', () => {
  it('round-trips all starter identities and derives the robot used by the engine', () => {
    for (const bp of STARTERS) {
      const item = parseBlueprint(JSON.stringify(bp));
      const d = deriveDesign(item);
      expect(item).toEqual(bp);
      expect(d.robot).toEqual(validateRobot(d.robot));
      expect(d.robot.lidarFov).toBe(bp.fov * Math.PI / 180);
      expect(d.cost).toBeLessThanOrEqual(d.budget);
      expect(Object.isFrozen(d.robot)).toBe(true);
    }
  });
  it('keeps appearance separate and isolates a frozen design from edits', () => {
    const draft = { ...STARTERS[0]! };
    const before = deriveDesign(draft);
    draft.rays = 5;
    expect(before.robot.lidarCount).toBe(9);
    expect(deriveDesign(draft).robot.lidarCount).toBe(5);
    expect(deriveDesign({ ...draft, finish: 'indigo' })).toEqual(deriveDesign(draft));
    expect(DEFAULT_CONFIG.robot.radius).toBe(9);
    const copy = cloneBlueprint(draft);
    expect(copy.id).not.toBe(draft.id);
    expect(deriveDesign(copy)).toEqual(deriveDesign(draft));
  });
  it('rejects malformed, oversized, out-of-budget and impossible designs', () => {
    for (const extra of [{ version: 2 }, { id: '../file' }, { name: ' ' }, { rays: NaN }, { battery: 'infinite' }, { wheels: [] }, { range: 1e250 }]) {
      expect(() => validateBlueprint({ ...STARTERS[0], ...extra })).toThrow();
    }
    expect(() => parseBlueprint(' '.repeat(8193))).toThrow(/8 KiB/);
    expect(() => validateBlueprint({ ...STARTERS[0], wheelbase: 24 })).toThrow(/diameter/);
    expect(() => validateBlueprint({ ...STARTERS[1], chassis: 'wide', motor: 'sprint', battery: 'extended' })).toThrow(/credits/);
  });
  it('saves and updates by identity, clones separately, and removes individually', async () => {
    const store = memory();
    const shelf = new BlueprintShelf(store, lock);
    shelf.reload();
    const bp = STARTERS[0]!;
    await shelf.save(bp);
    const copy = cloneBlueprint(bp);
    await shelf.save(copy);
    await shelf.save({ ...bp, name: 'New name' });
    expect(shelf.reload().map(b => b.name)).toEqual(['New name', copy.name]);
    await shelf.remove(bp.id);
    expect(shelf.reload()).toEqual([copy]);
  });
  it('refuses overfull, unreadable, oversized or unwritable storage and preserves data', async () => {
    const store = memory();
    const shelf = new BlueprintShelf(store, lock);
    shelf.reload();
    const bp = STARTERS[0]!;
    for (let n = 0; n < BLUEPRINT_LIMIT; n++) await shelf.save({ ...bp, id: 'unit-' + n });
    const full = store.getItem();
    await expect(shelf.save(bp)).rejects.toThrow(/12 blueprints/);
    expect(store.getItem()).toBe(full);
    for (const raw of ['{broken', JSON.stringify([bp, bp]), ' '.repeat(COLLECTION_BYTES + 1)]) {
      store.setItem('', raw);
      expect(() => shelf.reload()).toThrow(/preserved/);
      await expect(shelf.save(bp)).rejects.toThrow(/changed/);
      expect(store.getItem()).toBe(raw);
    }
    const quota = new BlueprintShelf({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, lock);
    quota.reload();
    await expect(quota.save(bp)).rejects.toThrow(/Export/);
    expect(() => new BlueprintShelf({ ...store, getItem: () => { throw new Error('denied'); } },lock).reload()).toThrow(/unavailable/);
    const unsupported = new BlueprintShelf(memory(), null);
    unsupported.reload();
    await expect(unsupported.save(bp)).rejects.toThrow(/coordinate/);
  });
  it('refuses stale saves and deletions and allows explicit reload and retry', async () => {
    const store = memory();
    const one = new BlueprintShelf(store, lock), two = new BlueprintShelf(store, lock);
    one.reload(); two.reload();
    const draft = { ...STARTERS[0], name: 'Uncommitted robot' };
    await one.save(STARTERS[1]);
    await expect(two.save(draft)).rejects.toThrow(/Another tab/);
    await expect(two.remove(STARTERS[1].id)).rejects.toThrow(/Another tab/);
    expect(two.reload()).toEqual([STARTERS[1]]);
    await two.save(draft);
    expect(one.reload()).toEqual([STARTERS[1], draft]);
  });
});
