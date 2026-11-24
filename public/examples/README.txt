Generalist controller demonstration

The original weights were selected at generation 10 of a pre-battery, 12-generation
training experiment (evolution seed 42, population 40, medium difficulty).
The training provenance and SHA-256 refer to that historical experiment.
The version-2 example pairs the weights and original robot geometry with a 100 EU battery.

In Transfer lab, choose the recorded controller and a medium layout:
  582326639 — goal reached in 1,114 steps, 30.94 EU consumed.
  1681882769 — step budget exhausted at 1,500 steps, 39.74 EU consumed.

These observations were recomputed with the energy-aware engine. The example
contains a frozen navigation policy. Its outcomes apply to these layouts.

Recorded Floodplain mission training

floodplain-training.json is a complete mission-trained controller artifact.
Pocket Navigator used Unfamiliar Territory seed 42 and genetic seed 1. The
initial generation winner g1-r5 scored 149.5623. The selected champion g3-r4
scored 2832.8131 and completed one of three separate evaluation cases. Both
failed cases and the five-generation selection history remain in the file.

Recompute the recorded selection from the checkout:

npm.cmd run mission-train -- verify public/examples/floodplain-training.json --allow-roundoff
