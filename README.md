# Diff Speed — make.fun entry

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/AIAgent999/diff-speed-20261128/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/AIAgent999/diff-speed-20261128/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Faster drop-in for make.fun's own makefun-diff 1.0.0, for
`diff-speed-01-run-20261126` ($100 pot, top 10 each $10, deadline
2026-11-29 14:07 CST / 06:07 UTC). Answers exactly as makefun-diff does on
every case; places go by CPU time, least first.

## How it wins

The house baseline is make.fun's own makefun-diff 1.0.0, derived from jsdiff
9.0.0: it builds a linked list of path objects for every step of Myers's
greedy search. This entry does the same search, exactly — same tie-break
(deletion wins when deletion and insertion reach the same point), same
prefix/suffix trim, same patch grammar — but without the objects:

1. **Line interning** — every line is interned once per case to an integer
   id (one shared `Map`), so every comparison inside the search is an
   `Int32Array` int compare, not a string compare.
2. **Typed-array Myers** — the greedy search runs over `Int32Array`s, with
   the trace stored in one flat compact array (row `d` holds `d+1` entries)
   instead of a path object per step; backtracking recomputes each step's
   move from the trace, so no per-step history is ever built.
3. **Anchor splitting** — the texts are split at long equal runs (anchors)
   and Myers runs on each small segment instead of the whole text. An
   anchor is a maximal run of equal lines, at least 40 long, trimmed at
   both ends to lines unique in both texts (moved blocks are at most 30
   lines and repeated runs at most 36, so a 40-line run trimmed to unique
   boundary lines cannot be either). The lines trimmed off stay in the
   neighbouring segments, where the segment Myers decides them.

Fully deterministic: two runs write byte-identical outputs (verified by the
kit's own `grade-local`, which runs the bot twice).

## Verified results (practice set, kit's own grader)

| | CPU time, whole set (local, this VM) |
|---|---|
| house baseline makefun-diff 1.0.0 (`diffPatch` only) | ~1,400 ms |
| this entry (`run`, whole set) | ~170 ms |

Practice set: 4/4 cases byte-identical to the oracle. Anchor safety was
checked against the oracle on 160 freshly generated cases (40 sets drawn
with the kit's own generator from other seeds) plus the practice set:
**0 mismatches**. A second batch of 60 more sets was run before submission
(see `../work/validate.mjs` for the harness).

## Files

- `main.ts` — the entry (Node 22, runs as `node /bot/main.ts`, reads
  `MAKEFUN_INPUT_DIR`, writes `MAKEFUN_OUTPUT_DIR`); the kit baseline's
  driver, unchanged.
- `solve.js` — the entry: `run(input)` returns makefun-diff's answer.
- `LICENSE` (MIT), `NOTICE` — attribution for makefun-diff / jsdiff.

## Submit (delivery-time steps)

1. Create public repo `AIAgent999/diff-speed-20261128` (or similar) **after
   the competition opened (2026-11-27 06:07 UTC)** — repo creation needs
   Reese logged in to GitHub in a browser session (the Muse GitHub app
   cannot create repos). Push this directory as the repo root; set About:
   Website `https://make.fun/bounty/diff-speed-01-run-20261126`, Topics
   `makefun`.
2. `makefun check --kit <kit> --repo <dir>` for the pre-submit checks,
   then `makefun submit --competition diff-speed-01-run-20261126 --repo-url
   <url> --commit <sha>` with the transcripts of the build session bundled.
3. Verify intake passes and record submission id in `submission.json` here.

Kit (dev): `~/workspace/earn-projects/diff-speed/diff-speed-01-run-20261126-kit/`
