import { clamp } from '../core/Physics';
import type { RobotAction, RobotController, RobotObservation, ScannerGeometry } from '../core/types';
import { lidarRayAngles } from '../sensors/LidarSensor';

/** A goal-seeking, sensor-only baseline with proximity steering and stall escape. */
export class ReactiveController implements RobotController {
  private stalled = 0;
  private escapeSteps = 0;
  private escapeDirection = 1;
  private bearings: number[] = [];
  reset(scanner: ScannerGeometry): void {
    this.stalled = 0; this.escapeSteps = 0; this.escapeDirection = 1;
    this.bearings = lidarRayAngles(0, scanner.lidarCount, scanner.lidarFov);
  }

  act(observation: RobotObservation): RobotAction {
    const rays = observation.lidar;
    let left = 0;
    let right = 0;
    let leftCount = 0;
    let rightCount = 0;
    let front = 1;
    for (let index = 0; index < rays.length; index++) {
      const ray = rays[index]!;
      const angle = this.bearings[index];
      if (Math.abs(angle) > Math.PI / 2) continue;
      if (angle < 0) { left += ray; leftCount++; }
      if (angle > 0) { right += ray; rightCount++; }
      if (Math.abs(angle) <= Math.PI / 6) front = Math.min(front, ray);
    }
    left = leftCount ? left / leftCount : front;
    right = rightCount ? right / rightCount : front;
    this.stalled = Math.abs(observation.linearVelocity) < 0.015 ? this.stalled + 1 : 0;
    if (this.stalled > 40) {
      this.escapeSteps = 45;
      this.escapeDirection = right >= left ? 1 : -1;
      this.stalled = 0;
    }
    if (this.escapeSteps > 0) {
      this.escapeSteps--;
      return { leftWheel: clamp(-0.2 + 0.55 * this.escapeDirection, -1, 1), rightWheel: clamp(-0.2 - 0.55 * this.escapeDirection, -1, 1) };
    }
    let turn = clamp(observation.goalBearing * 2.2, -0.8, 0.8);
    const avoidance = clamp((0.65 - front) / 0.5, 0, 1);
    if (avoidance > 0) {
      const direction = Math.abs(right - left) > 0.025 ? Math.sign(right - left) : (Math.sign(turn) || 1);
      turn = turn * (1 - avoidance) + direction * avoidance * 0.75;
    }
    const speed = clamp(front * 1.8, 0.08, 0.8) * (1 - Math.min(0.8, Math.abs(turn) * 0.8));
    return { leftWheel: clamp(speed + turn, -1, 1), rightWheel: clamp(speed - turn, -1, 1) };
  }
}
