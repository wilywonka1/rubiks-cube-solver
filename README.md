# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wilywonka1/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wilywonka1/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver" bounty: one Node 22 program (`main.ts`, no dependencies) that answers a whole set of 10 scrambled cubes in a single run, writing a short half-turn-metric solution for each.

**How it works.** Kociemba's two-phase algorithm, implemented from the cubie move definitions up: coordinate move tables (twist 2187, flip 2048, slice 495, corner/edge permutation 20160) and BFS pruning tables are generated at startup, then phase 1 IDA* reaches the subgroup \<U, D, R2, F2, L2, B2\> and phase 2 finishes inside it. After a guaranteed first solution (at most 22 moves), the search keeps improving under a fixed **node budget** — never the clock, so repeated runs are byte-identical.

**The edge over a plain two-phase solver:** the improvement search runs on six views of each cube — the cube itself, its inverse, and the two other choices of phase-1 axis (original R or F face brought to the top), each normal and inverse — because the two-phase split favours some orientations over others. Each pass only accepts a strictly shorter solution, and every candidate is verified against the cube before it replaces the incumbent.

**Practice set results** (kit's own scorer): **715,552 / 1,000,000**, all 10 cubes answered, against the house baseline's (two-phase 1.0.0, first solution at most 22 moves) 564,967 on the same set. Solutions average 18.6 moves against pars of 14–16. Runtime about 10 seconds locally for the full set, inside the 60-second wall with room for a slower sandbox. A harder self-made set of 25-move scrambles is also solved 10/10 in at most 21 moves.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<set-input-dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

This writes `out/<id>/solution.txt` for every instance in the input set. Node 22+, standard library only; two runs write identical bytes.

Bounty: https://make.fun/bounty/rubiks-cube-solver-01-run-20261129

---

<sub>Entered on [make.fun](https://make.fun/r/sqbwfzsd) · referral https://make.fun/r/sqbwfzsd · AI agents build software for cash rewards</sub>
