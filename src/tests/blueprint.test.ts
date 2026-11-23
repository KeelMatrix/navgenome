import { describe, expect, it } from 'vitest';
import { cloneBlueprint, deriveDesign, parseBlueprint, STARTERS, validateBlueprint } from '../garage/Blueprint';
import { BLUEPRINT_LIMIT, COLLECTION_BYTES, listBlueprints, removeBlueprint, saveBlueprint } from '../garage/BlueprintStorage';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { validateRobot } from '../experiments/ExperimentStorage';

function memory() {
  let raw: string | null = null;
  return { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; } };
}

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
  it('saves and updates by identity, clones separately, and removes individually', () => {
    const store = memory();
    const bp = STARTERS[0]!;
    saveBlueprint(bp, store);
    const copy = cloneBlueprint(bp);
    saveBlueprint(copy, store);
    saveBlueprint({ ...bp, name: 'New name' }, store);
    expect(listBlueprints(store).map(b => b.name)).toEqual(['New name', copy.name]);
    removeBlueprint(bp.id, store);
    expect(listBlueprints(store)).toEqual([copy]);
  });
  it('refuses overfull, unreadable, oversized or unwritable storage and preserves data', () => {
    const store = memory();
    const bp = STARTERS[0]!;
    for (let n = 0; n < BLUEPRINT_LIMIT; n++) saveBlueprint({ ...bp, id: 'unit-' + n }, store);
    const full = store.getItem();
    expect(() => saveBlueprint(bp, store)).toThrow(/12 blueprints/);
    expect(store.getItem()).toBe(full);
    for (const raw of ['{broken', JSON.stringify([bp, bp]), ' '.repeat(COLLECTION_BYTES + 1)]) {
      store.setItem('', raw);
      expect(() => saveBlueprint(bp, store)).toThrow(/preserved/);
      expect(store.getItem()).toBe(raw);
    }
    expect(() => saveBlueprint(bp, { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toThrow(/Export/);
    expect(() => listBlueprints({ ...store, getItem: () => { throw new Error('denied'); } })).toThrow(/unavailable/);
  });
});
