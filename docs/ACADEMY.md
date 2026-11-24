# Robotics Academy

Open **Garage → Start first lesson**, or choose **Academy** to pick any lesson or challenge. The question and field stay together throughout a trial. Set one design choice, select **Run experiment**, and watch the actual autonomous robot. **Pause experiment** keeps its position, controller memory and charge. **Resume experiment** continues that flight. Leaving the activity discards its unfinished run.

Each flight has the original mission geometry, ordered objectives and continuous battery. A comparison runs one robot at a time. Changing the controls prepares another experiment. **Save investigation** pins the finished flights and records a qualifying milestone in Personal Garage. Repeating the same saved experiment retains one investigation. An unsuccessful challenge can be saved for diagnosis. Campaign completion still requires a separate mission deployment.

**Garage → Open personal collection → Milestones → Open investigation** shows the original receipts. **Inspect flight → Verify and inspect replay** runs the frozen controller in a separate cancellable job and opens the tick inspector. **Export investigation** writes the recorded flights, exact hardware, weights where applicable and mutation seed. Opening a collection or recomputing a saved flight earns no new milestone.

![Published floodplain evaluation with the recorded trail, completed radio and unfinished evacuation beacon](images/academy-floodplain.png)

## Five experiments

Measured with the recommended defaults on fixed-step engine v3. Each comparison below used the same scenario except the explicit comparison of training and evaluation fields. [Detailed measurements, objective ticks, sensor samples and mutation parameters](fixtures/academy-outcomes.json)

| Lesson | User action | Measured feedback |
| --- | --- | --- |
| Fit through the route | Choose the chassis for Gate Scout's 24-unit gate. | The 34-unit wide body fails geometric preflight. The 18-unit compact body reaches the crew at tick 333, consuming 10.073 EU with zero contact steps. |
| See the problem | Compare the 90° reference fan against another angle, keeping nine rays and the same reactive driver. | Both the 90° and 270° flights deliver the medical kit at tick 473. Ray spacing changes from 11.25° to 33.75°. The wider fan leaves 90° outside coverage and draws more power. The flights consume 14.743 and 15.381 EU respectively. |
| Power is not everything | Compare Longhaul Rover's eco motor with a faster motor. | The eco/sprint pair completes three 30-tick inspections at 774/520 total ticks and uses 17.129/18.810 EU. Both register zero contacts and zero interrupted holds. Clock time alone would hide the extra charge spent. |
| What evolution changed | Enter a mutation seed. Refly the initial generation winner, the selected parent and a freshly mutated offspring. | On training floodplain 42 the initial winner times out at tick 1,300. Parent g3-r4 finishes at 895 ticks with zero contacts. Mutation seed 7 changes 8/66 weights. The offspring finishes at tick 1,066 with 187 contact steps. |
| Training is not generalization | Keep the published seed-1 champion and select an evaluation field. | It completes training floodplain 42 at tick 895. On evaluation field 1450100491 it reaches the radio at tick 832, records zero contacts and misses the evacuation beacon at tick 1,300. |

The neural lessons use the previously recorded seed-1 training artifact. These are fresh flights of those weights on **exploratory teaching cases**. The mutation uses the shared genetic operator at per-parameter probability 0.14 and Gaussian standard deviation 0.45. The export stores full-precision parent and offspring genomes. The inspector lists each changed index and its values directly from those weights. The initial generation winner and final champion reflect the complete genetic experiment, including selection and crossover. The matched parent/offspring pair measures one specific mutation.

The scanner result includes ring spacing, uncovered angle and the smallest observed ray distance in the live flight. Motor feedback includes the longest uninterrupted dwell and reset count. The inspector relates actual sensor input to wheel outputs and the following physics step. A timeout with zero contact steps establishes a missed objective without a measured contact.

## Three engineering challenges

Choose the recommended robot or the current Garage draft. Trial battery and motor changes apply to the experiment's frozen revision. Each challenge accepts alternative valid designs, requires autonomous reactive control with policy seed 0 and uses rules v1. Personal records rank qualifying local attempts under their recorded conditions using the mission's campaign score.

| Challenge | Fixed target | Measured design |
| --- | --- | --- |
| Thread the barrier | Complete Narrow Passage in ≤600 ticks with zero contact steps. | Compact Gate Scout qualifies in 333 ticks. A body that cannot geometrically clear the route fails preflight. |
| Reserve power | Complete both Power Outage stages using ≤24 EU. The launch depot provides at most 27 EU. | Longhaul Rover qualifies with either the 42-EU standard or 80-EU extended battery. The extended run uses 22.983 EU. Its light battery empties at tick 810 after reaching the relay. |
| Steady survey | Complete all three ordered inspection holds within the mission's 1,500 ticks using ≤20 EU. | Longhaul Rover qualifies with eco or sprint power. Their different time/energy tradeoffs appear in the investigation. |

Geometric preflight and the robot's completed flight are separate measurements. The fixed cases describe this local simulation. Results on a few teaching layouts give limited evidence for other tasks and physical robots.

## Run and verify the evidence

Each command runs from the checkout and chooses a new output filename. The CLI defaults to replaying the serialized controller weights. An optional second check regenerates the mutation from its recorded seed and requires the offspring weights to match exactly. Cross-runtime continuous roundoff acceptance applies only to the existing mission replay contract. [Numerical replay contract](MISSION_DIAGNOSTICS.md)

```powershell
node --import tsx scripts/academy.ts run mutation --mutation-seed 7 --out results/academy-mutation.json
node --import tsx scripts/academy.ts verify results/academy-mutation.json --regenerate-mutation
node --import tsx scripts/academy.ts verify downloaded-academy-investigation.json --allow-roundoff
node --import tsx scripts/academy.ts run energy-challenge --blueprint saved-design.json --out results/energy-trial.json
node --import tsx scripts/academy.ts measure --out results/academy-measurements.json
```

The busiest lesson runs three flights of at most 1,300 fixed ticks each. A single investigation export is limited to 512 KiB on import. The collection references its pinned, immutable flights. Removing a card leaves the recorded configuration with the attempt. Opening a stored investigation displays recorded measurements until you explicitly run replay verification.
