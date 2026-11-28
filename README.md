# Linehawk — a faster makefun-diff

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/TUHIN729/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/TUHIN729/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own **makefun-diff 1.0.0**, built for the
[Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126)
bounty ($100 pot, top 10 × $10). `solve.js` returns, for every case's input
`{ old, new }`, exactly the answer makefun-diff returns: make.fun's own patch
of the two texts, as one JSON string — identical on every case, or it is not
a drop-in at all.

## What it does

`run(input)` computes make.fun's patch of `input.old` into `input.new`:

- Lines are cut after every `\n` only (a `\r` is part of its line); a last
  line with no `\n` is a line too, and two lines are equal only when they
  are the same code units, newline presence included.
- The common prefix of lines is kept, then the common suffix of what is
  left; between them Myers's greedy search runs from the first lines,
  keeping on each diagonal the path reaching furthest into the old text,
  and when a deletion and an insertion reach the same point the deletion's
  path wins (jsdiff takes the insertion's — a deliberate difference, kept).
  No move goes past either text's end, no edge diagonal is pruned, and
  every run of equal lines is followed as far as it goes. The first path to
  reach both ends is the script.
- The patch is `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`,
  then per hunk `@ os ol ns nl` with `=` / `-` / `+` lines, deletions
  before insertions in each change run, up to 3 kept lines of context, runs
  at most 6 kept lines apart sharing a hunk, and a `%` line after a line
  that ends its text with no newline. Identical texts are the first line
  alone.

## How it is faster

- **Lines interned once to integer ids.** The raw pieces `split('\n')`
  returns are interned directly — no string is built per line — with one
  map for newline-terminated lines and one for a bare last line, since a
  line's newline presence is part of its identity. Every comparison in the
  search is then an int comparison.
- **Myers on Int32Array V-vectors.** One small vector per edit distance
  `d`, holding the furthest old-lines-consumed on each diagonal plus one
  (0 meaning no path reaches it, so no vector needs clearing). No object
  is allocated per diagonal per `d`, unlike the reference, which builds a
  path object and a component chain per step.
- **The path is recovered by walking the stored V snapshots back down**,
  replaying the vendor's tie-break at every step — so the recovered script
  is the vendor's script, not merely an equally short one. Exactness is
  never traded for speed: a single wrong case is no reward.

Measured locally (median of repeated runs, Node, `--no-incremental-marking`
as the harness runs it): **~3.1× faster than the house baseline** over 16
full-size generated cases (practice set + 3 fresh generator seeds), and
byte-identical answers on all of them. Full evidence, including the 511-case
fuzz run against the kit's oracle, is in [DOSSIER.md](DOSSIER.md).

## Run it

The harness runs `node /bot/main.ts` (Node 22). `main.ts` reads every case
from `/input/cases.json`, answers each one alone with `run()` from
`solve.js`, and writes `/output/answers.json` — one answer per case, in the
cases' order. Outside a container, `MAKEFUN_INPUT_DIR` and
`MAKEFUN_OUTPUT_DIR` stand in for `/input` and `/output`:

```sh
MAKEFUN_INPUT_DIR=./practice/input MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```

Grade it locally with the kit (Docker is not needed with the process driver):

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot <this repo> --driver process
```

## Files

- `solve.js` — the drop-in: dependency-free ES module, `run(input)`.
- `main.ts` — the program the harness runs.
- `DOSSIER.md` — benchmark evidence vs the reference.
- `LICENSE` — MIT.

Built for the make.fun bounty [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126?ref=ecdsgx0z).
