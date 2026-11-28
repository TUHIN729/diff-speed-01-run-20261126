# Dossier — Linehawk vs makefun-diff 1.0.0

Entry: **Linehawk — a faster makefun-diff** (`solve.js`, dependency-free ES
module; `main.ts` driver). Competition: `diff-speed-01-run-20261126`, $100
pot, top 10 × $10, deadline Sun 29 Nov 2026 12:07 Dhaka.

## What was built

`run(input)` returns make.fun's own patch of `{ old, new }` exactly as
makefun-diff 1.0.0 does — same line splitting (`\n` only), same common
prefix then suffix, same Myers greedy search with the deletion-wins
tie-break, same patch format, hunk grouping (3 kept lines of context, runs
at most 6 kept lines apart share a hunk) and `%` marker for a line with no
trailing newline. Faster by interning lines once to integer ids (raw
`split('\n')` pieces, two maps so a bare last line never equals a
newline-terminated one), and by running Myers on Int32Array V-vectors
(one per edit distance, no per-step objects), recovering the path by
walking the snapshots back down and replaying the vendor's tie-break.

## Correctness evidence

- **Practice set: 4/4 cases byte-identical** to
  `practice/reference/expected.json` (also verified through the entry's
  own `main.ts` run, answers compared as JSON values).
- **Fuzz vs the kit's oracle** (`program/generator/oracle.js`, the vendored
  makefun-diff 1.0.0): **511 cases, 0 mismatches** —
  - 35 hand-made edge cases (empty texts, one line, bare vs newline endings,
    CRLF vs LF, identical texts, fully disjoint texts, repeated-line
    grow/shrink, block swaps, reversals, blank lines, `\r` mid-line).
  - 400 random small cases (tiny alphabets, 0–40 lines, 1–8 edits of replace /
    delete / insert / swap / double / move-block, plus CRLF and bare endings
    — chosen to force many equally-short scripts, where the tie-break decides).
  - 60 random medium cases (500–3,000 lines, 20–200 edits).
  - 4 large edge cases (5,000-line fully disjoint texts, 20,000 identical
    lines, empty ↔ 3,000 lines).
  - **12 full-size cases from the kit's own generator** (`draw.ts`) on 3 fresh
    seeds (22k–38k lines each, the same shapes as the scored set: CRLF cases,
    bare endings, moved blocks, repeated runs) — byte-identical to the
    generated `expected.json` and to the oracle.

## Speed evidence (median of repeated runs, `run()` only, Node, `--no-incremental-marking`)

| Case set (4 cases each) | Linehawk | makefun-diff 1.0.0 | Speedup |
|---|---:|---:|---:|
| Practice set | 456 ms | 1,324 ms | 2.91× |
| Generator seed aaaabbbb… | 497 ms | 1,580 ms | 3.18× |
| Generator seed 11112222… | 373 ms | 1,233 ms | 3.31× |
| Generator seed 01234567… | 390 ms | 1,224 ms | 3.14× |
| **All 16 cases** | **1,715 ms** | **5,361 ms** | **3.13×** |

Per-case medians on the practice set: 118 ms / 121 ms / 97 ms / 97 ms vs
the baseline's 338 ms / 356 ms / 313 ms / 288 ms. Whole-program wall time
(`main.ts` on the practice set, including Node start-up and JSON
parse/stringify): ~0.84–1.05 s vs the house baseline's ~1.53–1.70 s.

## Notes

- Timings are local (this VM, shared CPU) and are only meaningful beside
  the baseline measured on the same machine, as the rules say — the heat
  re-times everything on its own hardware.
- The entry is deterministic: two runs on the same set write byte-identical
  outputs.
- Repository total is far under the 1 MiB cap (see file list in the build
  report).
