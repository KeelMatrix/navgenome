# Personal Garage

The Garage opens on your last selected saved robot. To start a first flight, choose **Pocket Navigator**, then **Choose rescue mission** and **First Response**. The compact body fits the route. The reactive controller steers using the robot’s own sensors. Deploy, watch it reach the beacon, and read the objective count, elapsed ticks, contacts and remaining energy. Choose **Save robot and flight** in the debrief and give the flight a name.

Return to the Garage to change one component. For example, compare the light and extended batteries on the same Power Outage assignment. Keep the first flight, revise the design, and retry the same scenario with the same controller. Save the second flight. Under **Open personal collection → Pinned flights**, select the two flights and compare their hardware, progress and measurements. A successful First Response and a failed Power Outage remain useful for different questions. [Campaign designs and measured outcomes](MISSION_VALIDATION.md)

![Personal Garage with two robots, two named controllers and a saved compact chassis revision](images/personal-garage-desktop.png)

## What a robot owns

| Collection section | What you can return to |
| --- | --- |
| **Robots** | Open a card and select a numbered physical revision. **Edit in workshop** opens that hardware. **Compare saved designs** shows component choices and the resulting numerical configuration. **Save robot** selects the saved card for your next visit. |
| **Controllers** | Choose a named controller to see its source, trained robot revision, LiDAR, network dimensions, selected candidate and genetic seed. **Open controller in training** restores the artifact's frozen hardware and weights. The training view can deploy it through **Use champion in Missions**. |
| **Pinned flights** | Select a success or failure to see its frozen deployment, measured outcome and objective events. **Verify and inspect replay** runs the selected receipt in bounded chunks. Pause, resume or cancel it. Scrub the trace after verification. **Retry frozen flight in Missions** opens a new deployment under its saved conditions. |
| **Milestones** | Reopen a lesson or challenge investigation with its original flights. Personal records include the eligible result count and the conditions for the score. The next lesson follows your locally earned milestones. |
| **Files** | Export the collection or preview a collection, mission report, trained controller or Academy investigation. Importing an investigation saves its original flights together as imported history. Individual flights, investigations and trained controllers can also be exported from their own workspaces. |

A card keeps its stable ID when renamed or recolored. A newly saved physical configuration adds a revision. Restoring an already saved configuration selects that revision again. A recorded flight keeps its own blueprint at deployment, derived robot configuration, mission, budget, controller and measurements. An earlier result still displays its original name and body after a card is edited.

**Clone robot card** creates a separate robot identity. The clone starts its own revision history. Removing a robot with linked evidence archives its card and preserves the referenced revisions. Removing an unreferenced card frees its slot. An archived card can be removed after its last linked flight and controller are removed. A saved investigation keeps its referenced flights pinned. Removing an investigation leaves its flights available and can remove a milestone or record if it was the last qualifying local evidence.

**Save controller to Garage** retains a complete mission-training artifact under a chosen name. The architecture and exact genome belong to the recorded scanner and hardware. A revised robot can use the reactive controller immediately. To fly it with neural control, select a compatible controller or train on its revised configuration. A named champion contains the selection history and measured cases. Restarting evolution begins a new training run. [Mission training](MISSION_TRAINING.md)

![Narrow Garage layout showing a saved robot, its two revisions and design comparison](images/personal-garage-narrow.png)

## Records and replay

Campaign completion requires a successful autonomous deployment. Practice records include the wheel commands. Academy credits require a completed local activity that meets its lesson or challenge rule. Importing, reading a saved investigation, or verifying a replay grants no completion credit. Repeating the same save is idempotent. Each earned activity counts once in the milestones total.

The best eligible local score wins within a specific challenge, rules version, task geometry and objective set, constraints, tick and energy limits, fixed timestep, controller, execution mode and evidence/engine versions. Alternative valid robot hardware may compete. Attempt comparisons list changed parts and derived values separately from changed conditions. When several conditions differ, the observed score difference cannot isolate any one change.

The comparison export carries both frozen receipts and their compatibility classification. Matching current versions, matching historical versions, and incompatible versions are distinct. A supported historical report can be inspected under its recorded engine. A current-engine verification runs only on compatible evidence. The collection preserves both original source provenance and the imported status of adopted evidence.

Verification recomputes each selected flight with its serialized controller and recorded Practice inputs when applicable. The original measurements stay available for comparison. Objective events, event order, terminal state and other discrete results must agree. Same-runtime checks require exact results. The existing absolute `1e-7` allowance applies to designated continuous fields across runtimes. Reports classify exact results, within-roundoff results, substantive mismatches and incompatible evidence separately. The aligned trace records the sensor input immediately before the action and the state after physics. Engine v3 corrected the curved-motion integration discrepancy documented for v2. [Measured curved cases and replay contract](MISSION_DIAGNOSTICS.md)

At a contact, inspection reset or battery exhaustion, select **Save diagnostic tick** in the pinned flight’s completed inspector. Each pin can hold one tick between 1 and its recorded length. The saved tick number is visible before running another verification. Reverification reopens that tick if it exists in the recomputed trace. **Clear saved tick** removes the bookmark while retaining the flight.

Regenerating a training run also regenerates its selected weights. A tiny change to even one weight fails strict genome identity, including when continuous roundoff is allowed. Replaying the saved genome and regenerating its population can consequently produce different verification classifications. Reopening, importing or deleting a controller preserves the separate evaluation-exposure ledger. Previously viewed examples and tasks remain exploratory. When exposure history is uncertain the app cannot certify a fresh assessment. [Training verification measurements](TRAINING_VALIDATION.md)

## Local retention and recovery

The personal collection uses one revision-checked IndexedDB transaction for each save. A flight and its hardware revision, or an investigation and its flights, commit together. The portable v1 file is capped at **3 MiB of encoded UTF-8 JSON**. The following limits also apply.

| Collection | Maximum |
| --- | ---: |
| Robot cards, including archived cards | 12 |
| Physical revisions per card | 12 |
| Named controller entries | 6 |
| Distinct pooled training artifacts | 12 |
| Pinned flights | 40 |
| Saved investigations | 20 |
| Individual trained controller | 384 KiB |
| Individual mission report | 512 KiB |

Large recordings can reach the byte ceiling first. In the measured Windows fixture, a 1,900-tick Practice report with long finite wheel values and multibyte metadata used 148,979 bytes. Twenty-one such pins with diagnostic bookmarks fit in 3,139,519 bytes. The twenty-second was refused. A 354-weight controller trained across 12 generations with three training and five evaluation scenarios used 37,269 bytes. Six named references to this artifact took 40,554 bytes in one collection. Repeated references share one serialized artifact. [Capacity fixtures](../src/tests/personal-capacity.test.ts)

Explicitly saved entries remain until you remove them. The campaign separately keeps four ordinary recent flights, two comparison slots and assignment bests. The original blueprint shelf still holds up to 12 designs in 8 KiB. Open an earlier blueprint and choose **Save robot** to add it to the personal collection. The training shelf retains its selected controller and case. The independent benchmark notebook opens under **Transfer lab**. Each existing shelf retains its own supported import and export formats. Opening the new Garage does not migrate earlier collections.

If a save fails, inspect the warning before leaving the tab. The saved collection remains visible. Storage failures keep the pending transaction in memory and expose **Export unsaved collection**. **Retry pending save** can recover from a transient failure. If another tab has committed a change, export your pending copy, choose **Reload collection**, explicitly discard the pending version, then preview the exported copy under **Files**. **Keep both and import** assigns separate identities where records conflict and preserves their frozen deployments. The preview identifies conflicts and the import commits the entire validated collection. Imported milestones remain historical.

An invalid or oversized file leaves the last valid selection available. Unreadable local data stays untouched. If the underlying storage is still blocked or damaged, keep a portable export before closing the tab. A quota or collection limit never evicts a saved flight to create room. When the file already exceeds a collection limit, export individual artifacts or deliberately remove entries first. For a conflicting write on the separate blueprint shelf, export your open draft, use **Reload saved blueprints**, review the other version, and then explicitly retry.

## Portable commands

Run these standalone PowerShell commands from the checkout after installation. Use **Export personal collection** to create `navgenome-personal-garage.json` in the working directory. The replay and regeneration examples each select the first saved row of the required kind. Inspection lists IDs for selecting a specific row.

```powershell
npm.cmd run --silent personal -- inspect navgenome-personal-garage.json
```

```powershell
$garageRows = npm.cmd run --silent personal -- inspect navgenome-personal-garage.json | ConvertFrom-Json; npm.cmd run --silent personal -- replay navgenome-personal-garage.json --attempt $garageRows.attempts[0].id
```

```powershell
$garageRows = npm.cmd run --silent personal -- inspect navgenome-personal-garage.json | ConvertFrom-Json; npm.cmd run --silent personal -- verify-controller navgenome-personal-garage.json --controller $garageRows.controllers[0].id
```

To assemble a portable collection from an individual exported attempt and the bundled training example, use a new output filename. This command writes imported evidence to that file.

```powershell
npm.cmd run --silent personal -- collect --attempt navgenome-pinned-flight.json --controller public/examples/floodplain-training.json --out rescue-collection.json
```

Commands emit JSON on stdout and input errors on stderr. Replay and regeneration exit successfully on exact evidence by default. Add `--allow-roundoff` to explicitly accept a within-roundoff result. Mismatched or incompatible evidence still exits unsuccessfully. The simulator measures behavior in its own two-dimensional model. Its measurements do not establish physical-robot performance.
