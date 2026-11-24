import type { RobotConfig } from '../core/types';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';

export const DESIGN_BUDGET = 100;
export const MAX_BLUEPRINT_BYTES = 8192;
export const CHASSIS = { compact: { radius: 9, cost: 8 }, standard: { radius: 13, cost: 12 }, wide: { radius: 17, cost: 16 } } as const;
export const MOTORS = {
  eco: { speed: 55, angular: 3, cost: 8 },
  balanced: { speed: 80, angular: 5, cost: 17 },
  sprint: { speed: 110, angular: 7, cost: 27 },
} as const;
export const BATTERIES = { light: { capacity: 18, cost: 7 }, standard: { capacity: 42, cost: 15 }, extended: { capacity: 80, cost: 27 } } as const;

export interface Blueprint {
  readonly format: 'navgenome-blueprint';
  readonly version: 1;
  readonly id: string;
  readonly name: string;
  readonly chassis: keyof typeof CHASSIS;
  readonly wheelbase: 14 | 18 | 24;
  readonly motor: keyof typeof MOTORS;
  readonly rays: 5 | 9 | 15;
  readonly range: 90 | 150 | 210;
  readonly fov: 90 | 180 | 270 | 360;
  readonly battery: keyof typeof BATTERIES;
  readonly finish: 'amber' | 'teal' | 'indigo';
}

const starter = (id: string, choices: Omit<Blueprint, 'format' | 'version' | 'id'>): Blueprint =>
  Object.freeze({ format: 'navgenome-blueprint', version: 1, id, ...choices });
export const STARTERS: readonly Blueprint[] = Object.freeze([
  starter('pocket-navigator', { name: 'Pocket Navigator', chassis: 'compact', wheelbase: 14, motor: 'balanced', rays: 9, range: 150, fov: 180, battery: 'standard', finish: 'amber' }),
  starter('panorama-scout', { name: 'Panorama Scout', chassis: 'standard', wheelbase: 18, motor: 'balanced', rays: 15, range: 210, fov: 270, battery: 'light', finish: 'teal' }),
  starter('longhaul-rover', { name: 'Longhaul Rover', chassis: 'wide', wheelbase: 24, motor: 'eco', rays: 5, range: 90, fov: 90, battery: 'extended', finish: 'indigo' }),
]);

function choice<T extends string | number>(v: unknown, options: readonly T[], label: string): T {
  if (!options.includes(v as T)) throw new Error('Unsupported ' + label + '. Choices: ' + options.join(', ') + '.');
  return v as T;
}

function designCost(bp: Blueprint): number {
  return CHASSIS[bp.chassis].cost + bp.wheelbase / 2 + MOTORS[bp.motor].cost + bp.rays
    + bp.range / 15 + bp.fov / 45 + BATTERIES[bp.battery].cost;
}

export function validateBlueprint(value: unknown): Blueprint {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a blueprint object.');
  const b = value as Record<string, unknown>;
  if (b.format !== 'navgenome-blueprint' || b.version !== 1) throw new Error('Unsupported blueprint format or version. Import a NavGenome blueprint v1.');
  if (Object.keys(b).some(key => !Object.hasOwn(STARTERS[0]!, key))) throw new Error('Blueprint contains unrecognized fields.');
  if (typeof b.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(b.id)) throw new Error('Invalid blueprint ID.');
  if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 48 || /[\u0000-\u001f\u007f]/.test(b.name)) throw new Error('Enter a design name of 1 to 48 printable characters.');
  const bp: Blueprint = {
    format: b.format, version: b.version, id: b.id, name: b.name.trim(),
    chassis: choice(b.chassis, ['compact', 'standard', 'wide'] as const, 'chassis'),
    wheelbase: choice(b.wheelbase, [14, 18, 24] as const, 'wheelbase'),
    motor: choice(b.motor, ['eco', 'balanced', 'sprint'] as const, 'motor'),
    rays: choice(b.rays, [5, 9, 15] as const, 'ray count'), range: choice(b.range, [90, 150, 210] as const, 'range'),
    fov: choice(b.fov, [90, 180, 270, 360] as const, 'fan angle'),
    battery: choice(b.battery, ['light', 'standard', 'extended'] as const, 'battery'),
    finish: choice(b.finish, ['amber', 'teal', 'indigo'] as const, 'finish'),
  };
  if (bp.wheelbase > CHASSIS[bp.chassis].radius * 2) throw new Error('Wheelbase exceeds the chassis diameter. Choose a narrower axle or a larger chassis.');
  const cost = designCost(bp);
  if (cost > DESIGN_BUDGET) throw new Error('Parts cost ' + cost + ' of ' + DESIGN_BUDGET + ' credits. Choose a less costly component.');
  return Object.freeze(bp);
}

export function deriveDesign(value: Blueprint) {
  const bp = validateBlueprint(value);
  const motor = MOTORS[bp.motor];
  const robot: RobotConfig = Object.freeze({
    ...DEFAULT_ROBOT, radius: CHASSIS[bp.chassis].radius, wheelbase: bp.wheelbase,
    maxWheelSpeed: motor.speed, maxAngularSpeed: motor.angular,
    lidarCount: bp.rays, lidarRange: bp.range, lidarFov: bp.fov * Math.PI / 180,
    batteryCapacity: BATTERIES[bp.battery].capacity,
  });
  return Object.freeze({ robot, cost: designCost(bp), budget: DESIGN_BUDGET });
}

export function parseBlueprint(text: string): Blueprint {
  if (text.length > MAX_BLUEPRINT_BYTES || new TextEncoder().encode(text).length > MAX_BLUEPRINT_BYTES) throw new Error('Blueprint exceeds the 8 KiB import limit.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Could not read blueprint JSON.'); }
  return validateBlueprint(value);
}

const componentKeys = ['chassis', 'wheelbase', 'motor', 'rays', 'range', 'fov', 'battery', 'finish'] as const;

export function compareParts(left: Blueprint, right: Blueprint) {
  return componentKeys.filter(part => left[part] !== right[part])
    .map(part => ({ part, before: left[part], after: right[part] }));
}

export function compareRobotConfigs(left: RobotConfig, right: RobotConfig) {
  return (Object.keys(left) as (keyof RobotConfig)[]).filter(field => left[field] !== right[field])
    .map(field => ({ field, before: left[field], after: right[field] }));
}

export function cloneBlueprint(original: Blueprint): Blueprint {
  const bp = validateBlueprint(original);
  return validateBlueprint({ ...bp, id: crypto.randomUUID(), name: bp.name.slice(0, 41) + ' (copy)' });
}
