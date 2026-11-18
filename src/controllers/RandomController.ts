import { SeededRandom } from '../core/Random';
import type { RobotAction, RobotController } from '../core/types';

/** Holds random wheel commands for 20 frames so the baseline explores coherently. */
export class RandomController implements RobotController {
  private rng: SeededRandom;
  private remaining = 0;
  private action: RobotAction = { leftWheel: 0, rightWheel: 0 };
  constructor(private readonly seed: number) { this.rng = new SeededRandom(seed); }
  reset(): void { this.rng = new SeededRandom(this.seed); this.remaining = 0; }
  act(): RobotAction {
    if (this.remaining <= 0) {
      this.action = { leftWheel: this.rng.next() * 2 - 1, rightWheel: this.rng.next() * 2 - 1 };
      this.remaining = 20;
    }
    this.remaining -= 1;
    return { ...this.action };
  }
}
