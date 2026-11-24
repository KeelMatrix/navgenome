import { SeededRandom } from '../core/Random';
import type { Obstacle, World } from '../core/types';
import { validateReachability } from '../environments/Reachability';
import { DESIGN_BUDGET, STARTERS, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { immutableCopy } from '../robust/Evaluation';

export const MISSION_IDS = ['first-response', 'survey-sweep', 'supply-run', 'narrow-passage', 'unfamiliar-territory', 'power-outage'] as const;
export type MissionId = typeof MISSION_IDS[number];
export interface MissionObjective {
  id: string;
  label: string;
  kind: 'reach' | 'inspect' | 'pickup' | 'deliver';
  region: World['goal'];
  dependsOn: string | null;
  dwellTicks: number;
  maxSpeed: number | null;
  packageId: string | null;
}
export interface MissionPlan {
  version: 1;
  scoringVersion: 1;
  id: MissionId;
  scenarioId: string;
  title: string;
  briefing: string;
  designTip: string;
  recommended: Blueprint;
  constraints: { maxDesignCost: number };
  generatorVersion: 'rescue-atlas-v1' | 'floodplain-v1';
  seed: number | null;
  world: World;
  objectives: MissionObjective[];
  maxSteps: number;
  energyLimit: number | null;
}

const pocket = STARTERS[0]!;
const rover = STARTERS[2]!;
const gateScout = validateBlueprint({ ...pocket, id: 'gate-scout', name: 'Gate Scout', rays: 5 });

type Site = Omit<MissionObjective, 'dependsOn'>;
function post(id: string, label: string, x: number, y: number, radius = 20): Site {
  return { id, label, kind: 'reach', region: { x, y, radius }, dwellTicks: 1, maxSpeed: null, packageId: null };
}
function survey(id: string, label: string, x: number, y: number): Site {
  return { ...post(id, label, x, y, 32), kind: 'inspect', dwellTicks: 30, maxSpeed: 45 };
}
function packageSite(id: 'pickup' | 'deliver', label: string, x: number, y: number): Site {
  return { ...post(id, label, x, y, 25), kind: id, packageId: 'medical-kit' };
}
function circle(x: number, y: number, radius: number): Obstacle {
  return { kind: 'circle', x, y, radius };
}

interface Layout {
  width: number;
  height: number;
  spawn: World['spawn'];
  obstacles: Obstacle[];
  sites: Site[];
}
interface Assignment {
  title: string;
  briefing: string;
  designTip: string;
  recommended: Blueprint;
  maxSteps: number;
  energyLimit?: number;
  layout: Layout;
}
const assignments: Record<MissionId, Assignment> = {
  'first-response': {
    title: 'First Response', briefing: 'A stranded crew has lit a rescue beacon. Drive into its marked circle to make contact.',
    designTip: 'Pocket Navigator has enough drive speed and charge to cross the open field.',
    recommended: pocket, maxSteps: 600,
    layout: { width: 620, height: 360, spawn: { x: 100, y: 198, heading: 0 }, obstacles: [circle(275, 60, 24), circle(405, 300, 20)],
      sites: [post('beacon', 'Reach the rescue beacon', 420, 198, 24)] },
  },
  'survey-sweep': {
    title: 'Survey Sweep', briefing: 'Survey three damage sites in order. Stay inside each circle at 45 u/s or slower for 30 consecutive ticks. Leaving or speeding up restarts that site.',
    designTip: 'Longhaul Rover’s eco motor makes a steady survey pass. A faster robot can cross a site before its scan finishes.',
    recommended: rover, maxSteps: 1500,
    layout: { width: 840, height: 420, spawn: { x: 100, y: 220, heading: 0 }, obstacles: [circle(350, 75, 30), circle(540, 352, 25)],
      sites: [survey('bridge', 'Inspect the bridge', 245, 190), survey('clinic', 'Inspect the clinic', 445, 265), survey('shelter', 'Inspect the shelter', 625, 165)] },
  },
  'supply-run': {
    title: 'Supply Run', briefing: 'Collect the medical kit at the depot, then carry it to the field hospital. Your robot can carry one package.',
    designTip: 'Pocket Navigator has the charge for both legs and a short wheelbase for the turn out of the depot.',
    recommended: pocket, maxSteps: 1100,
    layout: { width: 760, height: 440, spawn: { x: 100, y: 240, heading: 0 }, obstacles: [circle(462, 95, 32), circle(275, 369, 21)],
      sites: [packageSite('pickup', 'Collect the medical kit', 310, 166), packageSite('deliver', 'Deliver to the field hospital', 590, 292)] },
  },
  'narrow-passage': {
    title: 'Narrow Passage', briefing: 'Reach the trapped crew through the 24-unit opening in the flood barrier.',
    designTip: 'Gate Scout uses the compact 18-unit chassis and five forward-fan rays. The larger chassis cannot clear the opening.',
    recommended: gateScout, maxSteps: 900,
    layout: { width: 650, height: 360, spawn: { x: 125, y: 180, heading: 0 },
      obstacles: [{ kind: 'rect', x: 300, y: 0, width: 24, height: 168 }, { kind: 'rect', x: 300, y: 192, width: 24, height: 168 }],
      sites: [post('crew', 'Reach the trapped crew', 500, 180)] },
  },
  'unfamiliar-territory': {
    title: 'Unfamiliar Territory', briefing: 'Locate the field radio and then the evacuation beacon. Flood debris and post locations vary with the scenario seed.',
    designTip: 'Pocket Navigator can turn between the low islands. Retry preserves this floodplain for the next design.',
    recommended: pocket, maxSteps: 1300,
    layout: { width: 800, height: 430, spawn: { x: 105, y: 210, heading: 0 }, obstacles: [circle(280, 92, 34), circle(485, 338, 28)],
      sites: [post('radio', 'Reach the field radio', 365, 195), post('evacuation', 'Reach the evacuation beacon', 630, 235)] },
  },
  'power-outage': {
    title: 'Power Outage', briefing: 'Activate the emergency relay, then return to the charging bay. The depot can issue at most 27 EU for the whole trip.',
    designTip: 'Longhaul Rover’s eco motor and modest scanner conserve charge. The light battery carries only 18 EU.',
    recommended: rover, maxSteps: 1900, energyLimit: 27,
    layout: { width: 775, height: 455, spawn: { x: 135, y: 210, heading: 0 }, obstacles: [circle(350, 80, 29), circle(440, 365, 33)],
      sites: [post('relay', 'Activate the emergency relay', 530, 205, 24), post('bay', 'Return to the charging bay', 145, 270, 26)] },
  },
};

export interface MissionClearance { reachable: boolean; reason: string }
/** Inspect each entire region and its incoming leg. The route is preflight evidence only. */
export function checkMissionClearance(plan: Pick<MissionPlan, 'world' | 'objectives'>, radius: number): MissionClearance {
  let spawn = plan.world.spawn;
  for (const objective of plan.objectives) {
    const leg = { ...plan.world, spawn, goal: objective.region };
    const result = validateReachability(leg, { robotRadius: radius, safetyMargin: 0, gridSize: 8, maxCells: 10000 });
    if (!result.reachable) return { reachable: false, reason: objective.label + ' — ' + result.reason + '. Try a smaller chassis.' };
    spawn = { x: objective.region.x, y: objective.region.y, heading: 0 };
  }
  return { reachable: true, reason: 'All objective regions and connecting legs clear this chassis.' };
}

// Sample whole sites and debris together. Reject obstructed landing areas before
// an attempt is shown; a fixed clear survey site bounds even the worst seed.
export const FLOODPLAIN_ATTEMPTS = 4;
function floodplainCandidate(rng: SeededRandom, template: Layout): Layout {
  const side = rng.int(2) === 0 ? -1 : 1;
  return { ...template, spawn: { x: 85 + rng.int(35), y: 181 + rng.int(60), heading: 0 },
    obstacles: [circle(250 + rng.int(120), 215 + side * (25 + rng.int(115)), 26 + rng.int(20)),
      circle(432 + rng.int(134), 215 - side * (45 + rng.int(112)), 23 + rng.int(16))],
    sites: [post('radio', 'Reach the field radio', 320 + rng.int(72), 177 + rng.int(68)),
      post('evacuation', 'Reach the evacuation beacon', 610 + rng.int(65), 172 + rng.int(83))] };
}
function buildPlan(id: MissionId, seed: number | null, layout: Layout): MissionPlan {
  const a = assignments[id];
  const generatorVersion = seed === null ? 'rescue-atlas-v1' : 'floodplain-v1';
  const scenarioId = seed === null ? generatorVersion + '/' + id : generatorVersion + '/' + seed;
  const objectives = layout.sites.map((site, i) => ({ ...site, dependsOn: i ? layout.sites[i - 1]!.id : null }));
  return { version: 1, scoringVersion: 1, id, scenarioId, title: a.title, briefing: a.briefing, designTip: a.designTip,
    recommended: a.recommended, constraints: { maxDesignCost: DESIGN_BUDGET }, generatorVersion, seed, maxSteps: a.maxSteps,
    energyLimit: a.energyLimit ?? null, objectives,
    world: { id: scenarioId, name: a.title, description: a.briefing, width: layout.width, height: layout.height,
      spawn: layout.spawn, goal: objectives[0]!.region, obstacles: layout.obstacles, checkpoints: [] } };
}
export function createMissionPlan(id: MissionId, seed = 42): MissionPlan {
  if (!MISSION_IDS.includes(id)) throw new Error('Unknown rescue assignment.');
  const template = assignments[id].layout;
  if (id !== 'unfamiliar-territory') return immutableCopy(buildPlan(id, null, template));
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Scenario seed must be an unsigned 32-bit integer.');
  const rng = new SeededRandom(seed);
  for (let attempt = 0; attempt < FLOODPLAIN_ATTEMPTS; attempt++) {
    const candidate = buildPlan(id, seed, floodplainCandidate(rng, template));
    if (checkMissionClearance(candidate, 17).reachable) return immutableCopy(candidate);
  }
  return immutableCopy(buildPlan(id, seed, template));
}

/** Only these versioned assignments can award campaign progress. Check the
 * entire submitted shape against the definition, bounding traversal by the
 * trusted schema even for malformed arrays, references or deeply nested JSON. */
function matchesDefinition(value: unknown, expected: unknown): boolean {
  if (value === expected) return true;
  if (expected === null || typeof expected !== 'object' || !value || typeof value !== 'object') return false;
  if (Array.isArray(expected)) return Array.isArray(value) && value.length === expected.length && expected.every((v, i) => matchesDefinition(value[i], v));
  if (Array.isArray(value)) return false;
  const fields = Object.entries(expected);
  return Object.keys(value).length === fields.length && fields.every(([k, v]) => Object.hasOwn(value, k) && matchesDefinition((value as Record<string, unknown>)[k], v));
}
export function validateMissionPlan(value: unknown): MissionPlan {
  if (!value || typeof value !== 'object') throw new Error('Missing mission plan.');
  const input = value as Partial<MissionPlan>;
  if (input.version !== 1 || !input.id || !MISSION_IDS.includes(input.id)) throw new Error('Unsupported rescue assignment or mission plan version.');
  if (input.id === 'unfamiliar-territory' && typeof input.seed !== 'number') throw new Error('Generated mission is missing its seed.');
  const expected = createMissionPlan(input.id, input.seed ?? 42);
  if (!matchesDefinition(input, expected)) throw new Error('Frozen mission geometry, objectives, budgets or identity differ from the versioned assignment.');
  return immutableCopy(input as MissionPlan);
}
