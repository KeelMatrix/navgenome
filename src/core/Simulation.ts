import { collides } from './Collision';
import { energyRate } from './Energy';
import { clamp, integratePhysics } from './Physics';
import { senseLidar } from '../sensors/LidarSensor';
import { senseGoal } from '../sensors/GoalSensor';
import type { EvaluationResult, RobotConfig, RobotController, RobotObservation, RobotState, Vec2, World } from './types';

export class Simulation {
  readonly state: RobotState;
  observation: RobotObservation;
  readonly trail: Vec2[] = [];
  readonly config: Readonly<RobotConfig>;

  constructor(readonly world: World, config: RobotConfig, private readonly controller: RobotController, id = 'robot') {
    this.config = Object.freeze({ ...config });
    if (!Number.isFinite(config.batteryCapacity) || config.batteryCapacity <= 0) throw new Error('Battery capacity must be positive and finite');
    if (![config.radius, config.wheelbase, config.maxWheelSpeed, config.maxAngularSpeed, config.lidarRange, config.fixedDt].every(value => Number.isFinite(value) && value > 0)) throw new Error('Robot dimensions, speed, range and timestep must be positive');
    if (!Number.isInteger(config.maxSteps) || config.maxSteps < 1 || !Number.isInteger(config.lidarCount) || config.lidarCount < 1) throw new Error('Episode steps and sensor count must be positive integers');
    if (!Number.isFinite(config.lidarFov) || config.lidarFov < 0 || config.lidarFov > Math.PI * 2) throw new Error('LiDAR field of view must be between 0 and 2π');
    if (collides(world, world.spawn, config.radius)) throw new Error('Robot spawn collides with the course');
    const distance = Math.hypot(world.goal.x - world.spawn.x, world.goal.y - world.spawn.y);
    const arrived = distance <= world.goal.radius;
    this.state = { id, x: world.spawn.x, y: world.spawn.y, heading: world.spawn.heading, leftWheel: 0, rightWheel: 0, linearVelocity: 0, angularVelocity: 0, steps: 0, collisions: 0, distanceTraveled: 0, startGoalDistance: distance, minGoalDistance: distance, goalDistance: distance, goalReached: arrived, stationarySteps: 0, checkpointsReached: 0, done: arrived,
      energyRemaining: config.batteryCapacity, energyUsed: 0, terminationReason: arrived ? 'goal' : null };
    controller.reset({ lidarCount: config.lidarCount, lidarFov: config.lidarFov });
    this.observation = this.observe();
    this.trail.push({ x: this.state.x, y: this.state.y });
  }

  private observe(): RobotObservation {
    return { lidar: senseLidar(this.world, this.state, this.config), ...senseGoal(this.world, this.state, this.config), linearVelocity: clamp(this.state.linearVelocity / this.config.maxWheelSpeed, -1, 1), angularVelocity: clamp(this.state.angularVelocity / this.config.maxAngularSpeed, -1, 1) };
  }

  step(): void {
    if (this.state.done) return;
    // Observations contain no geometry or mutable references to simulation state.
    const action = this.controller.act(this.observation);
    integratePhysics(this.state, action, this.world, this.config);
    this.state.steps += 1;
    this.state.goalDistance = Math.hypot(this.world.goal.x - this.state.x, this.world.goal.y - this.state.y);
    this.state.minGoalDistance = Math.min(this.state.minGoalDistance, this.state.goalDistance);
    const checkpoint = this.world.checkpoints[this.state.checkpointsReached];
    if (checkpoint && Math.hypot(checkpoint.x - this.state.x, checkpoint.y - this.state.y) <= checkpoint.radius) this.state.checkpointsReached += 1;
    this.state.goalReached = this.state.goalDistance <= this.world.goal.radius;
    // Charge normalized wheel commands even when a wall blocks translation.
    const draw = energyRate(this.config, this.state.leftWheel, this.state.rightWheel) * this.config.fixedDt;
    this.state.energyRemaining = Math.max(0, this.state.energyRemaining - draw);
    this.state.energyUsed = this.config.batteryCapacity - this.state.energyRemaining;
    if (this.state.goalReached) this.state.terminationReason = 'goal';
    else if (this.state.energyRemaining === 0) this.state.terminationReason = 'battery';
    else if (this.state.steps >= this.config.maxSteps) this.state.terminationReason = 'step-budget';
    this.state.done = this.state.terminationReason !== null;
    this.observation = this.observe();
    if (this.state.steps % 5 === 0 || this.state.done) {
      this.trail.push({ x: this.state.x, y: this.state.y });
      if (this.trail.length > 400) this.trail.shift();
    }
  }

  result(): EvaluationResult {
    return { terminationReason: this.state.terminationReason, energyRemaining: this.state.energyRemaining, energyUsed: this.state.energyUsed,
      goalReached: this.state.goalReached, timeToGoal: this.state.goalReached ? this.state.steps * this.config.fixedDt : null, finalDistance: this.state.goalDistance, minDistance: this.state.minGoalDistance, startDistance: this.state.startGoalDistance, collisions: this.state.collisions, distanceTraveled: this.state.distanceTraveled, steps: this.state.steps, maxSteps: this.config.maxSteps, stationarySteps: this.state.stationarySteps, checkpointsReached: this.state.checkpointsReached, totalCheckpoints: this.world.checkpoints.length, fitness: 0 };
  }
}
