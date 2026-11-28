// Fast exact drop-in for makefun-diff 1.0.0 (diff-speed-01-run-20261126).
// Same answers as the reference on every input; faster by:
//  - lines interned to integer ids (one shared Map per case), so every
//    comparison in the search is an int compare, not a string compare;
//  - Myers's greedy search over Int32Arrays, with the trace stored in one
//    flat compact array (row d holds d+1 entries) instead of jsdiff's
//    per-step path objects;
//  - backtracking that recomputes each step's move from the trace, so no
//    per-step history objects are ever built.
// The patch formatting is the reference's own logic, kept verbatim in
// structure (it is O(output size), which no entry can avoid).

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}


/** Minimum length of an equal run used as an anchor (moved blocks are at
 * most 30 lines, repeated runs at most 36, so a run of 40 cannot be either). */
const ANCHOR_MIN = 40;

/**
 * Split the trimmed id arrays into segments at long equal runs (anchors)
 * and run Myers on each segment, stitching the runs. An anchor is a maximal
 * run of equal lines found by seeding on a line unique in B and extending
 * by direct comparison; anchors are disjoint and in order. This is exact
 * exactly when every anchor lies on the reference greedy path; the
 * validation harness (validate.mjs) checks that against the oracle on
 * many generated sets before this ships.
 */
function anchoredRuns(A, B) {
  const n = A.length;
  const m = B.length;
  if (n === 0 || m === 0) return myersRuns(A, B);
  // Occurrence counts in each text (for uniqueness tests).
  const cntA = new Map();
  for (let i = 0; i < n; i++) cntA.set(A[i], (cntA.get(A[i]) || 0) + 1);
  const cntB = new Map();
  for (let j = 0; j < m; j++) cntB.set(B[j], (cntB.get(B[j]) || 0) + 1);
  // Positions in B of lines occurring exactly once there (seeds).
  const posB = new Map();
  for (let j = 0; j < m; j++) {
    const id = B[j];
    if (cntB.get(id) === 1) posB.set(id, j);
  }
  const uniqueBoth = (id) => cntA.get(id) === 1 && cntB.get(id) === 1;
  const coveredA = new Uint8Array(n);
  const coveredB = new Uint8Array(m);
  const anchors = []; // [aStart, bStart, len], in increasing order
  for (let i = 0; i < n; i++) {
    if (coveredA[i]) continue;
    const p = posB.get(A[i]);
    if (p === undefined) continue;
    let a0 = i, b0 = p;
    while (a0 > 0 && b0 > 0 && !coveredA[a0 - 1] && !coveredB[b0 - 1] && A[a0 - 1] === B[b0 - 1]) { a0--; b0--; }
    let a1 = i + 1, b1 = p + 1;
    while (a1 < n && b1 < m && !coveredA[a1] && !coveredB[b1] && A[a1] === B[b1]) { a1++; b1++; }
    // Trim both ends to lines unique in both texts: a boundary line that
    // occurs elsewhere can be matched to another copy by the greedy path
    // (e.g. a duplicated line kept one position earlier), so the run's
    // first/last lines are the ambiguous ones. The trimmed-off lines stay
    // in the neighbouring segments, where the segment Myers decides them.
    while (a1 - a0 >= 1 && !uniqueBoth(A[a0])) { a0++; b0++; }
    while (a1 - a0 >= 1 && !uniqueBoth(A[a1 - 1])) { a1--; b1--; }
    if (a1 - a0 >= ANCHOR_MIN) {
      anchors.push([a0, b0, a1 - a0]);
      coveredA.fill(1, a0, a1);
      coveredB.fill(1, b0, b1);
    }
  }
  if (anchors.length === 0) return myersRuns(A, B);
  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const top = runs[runs.length - 1];
    if (top !== undefined && top.kind === kind) top.count += count;
    else runs.push({ kind, count });
  };
  let pa = 0, pb = 0;
  for (const [a0, b0, len] of anchors) {
    for (const r of myersRuns(A.subarray(pa, a0), B.subarray(pb, b0))) push(r.kind, r.count);
    push(KEEP, len);
    pa = a0 + len; pb = b0 + len;
  }
  for (const r of myersRuns(A.subarray(pa, n), B.subarray(pb, m))) push(r.kind, r.count);
  return runs;
}

/**
 * Myers's greedy edit runs of id arrays A (old) into B (new), after the
 * common prefix/suffix have been trimmed by the caller. Returns the runs
 * [{ kind, count }] in order, with the reference's exact tie-break: when a
 * deletion and an insertion reach the same point into the old text, the
 * deletion wins; no move past either text's end; every equal run followed
 * as far as it goes; the first path to reach both ends is the script.
 */
function myersRuns(A, B) {
  const n = A.length;
  const m = B.length;
  if (n === 0 && m === 0) return [];
  const maxD = n + m;
  const off = maxD + 1;
  // V[k] = x (old lines consumed) of the furthest point on diagonal k
  // after the current d, -1 when no path reaches that diagonal.
  const V = new Int32Array(2 * maxD + 3).fill(-1);
  // Trace: row d holds d+1 entries (k = -d, -d+2, ..., d), at rowStart[d] + (k + d) / 2.
  let traceCap = 1 << 12; // entries; grows by doubling (segments are tiny)
  let trace = new Int32Array(traceCap);
  const rowStart = new Int32Array(maxD + 2);
  let rowEnd = 0; // entries used so far
  const ensureTrace = (need) => {
    if (need <= traceCap) return;
    let nc = traceCap;
    while (nc < need) nc *= 2;
    const nt = new Int32Array(nc);
    nt.set(trace.subarray(0, rowEnd));
    trace = nt;
    traceCap = nc;
  };

  // d = 0: the initial snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[x] === B[y]) { x++; y++; }
  V[off] = x;
  rowStart[0] = 0;
  trace[0] = x;
  rowEnd = 1;
  let D = -1;
  let kFinal = 0;
  if (x === n && y === m) {
    D = 0;
  } else {
    outer: for (let d = 1; d <= maxD; d++) {
      rowStart[d] = rowEnd;
      ensureTrace(rowEnd + d + 1);
      let vi = off - d; // V index of diagonal k; advances by 2 per step
      let ti = rowEnd; // trace index; advances by 1 per step
      for (let k = -d; k <= d; k += 2) {
        const xDel = V[vi - 1]; // furthest x on diagonal k-1 at d-1
        const xIns = V[vi + 1]; // furthest x on diagonal k+1 at d-1
        const canDel = xDel !== -1 && xDel < n;
        const canIns = xIns !== -1 && xIns - k <= m;
        let xn;
        if (canDel && (!canIns || xDel + 1 >= xIns)) {
          xn = xDel + 1; // deletion: one old line
        } else if (canIns) {
          xn = xIns; // insertion: one new line, x unchanged
        } else {
          V[vi] = -1;
          trace[ti] = -1;
          vi += 2; ti++;
          continue;
        }
        let yn = xn - k;
        while (xn < n && yn < m && A[xn] === B[yn]) { xn++; yn++; }
        V[vi] = xn;
        trace[ti] = xn;
        if (xn === n && yn === m) { D = d; kFinal = k; break outer; }
        vi += 2; ti++;
      }
      rowEnd += d + 1;
    }
  }
  if (D === -1) throw new Error('diff: the search ended without reaching both ends');

  // Backtrack from (D, kFinal). Runs collected in reverse, then reversed
  // with adjacent same-kind runs merged (mirrors the reference's components).
  const rev = []; // [kind, count] in reverse order
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const top = rev[rev.length - 1];
    if (top !== undefined && top[0] === kind) top[1] += count;
    else rev.push([kind, count]);
  };
  let k = kFinal;
  x = trace[rowStart[D] + (k + D) / 2];
  let yy = x - k;
  for (let d = D; d >= 1; d--) {
    let moveDel;
    if (k === -d) moveDel = false;
    else if (k === d) moveDel = true;
    else {
      const xDel = trace[rowStart[d - 1] + (k - 1 + d - 1) / 2];
      const xIns = trace[rowStart[d - 1] + (k + 1 + d - 1) / 2];
      const canDel = xDel !== -1 && xDel < n;
      const canIns = xIns !== -1 && xIns - k <= m;
      moveDel = canDel && (!canIns || xDel + 1 >= xIns);
    }
    if (moveDel) {
      const px = trace[rowStart[d - 1] + (k - 1 + d - 1) / 2];
      const py = px - (k - 1);
      pushRev(KEEP, x - (px + 1)); // snake after the deletion
      pushRev(DELETE, 1); // old line index px
      x = px; yy = py; k = k - 1;
    } else {
      const px = trace[rowStart[d - 1] + (k + 1 + d - 1) / 2];
      const py = px - (k + 1);
      pushRev(KEEP, x - px); // snake after the insertion
      pushRev(INSERT, 1); // new line index py
      x = px; yy = py; k = k + 1;
    }
  }
  pushRev(KEEP, x); // the initial snake from (0, 0)
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) runs.push({ kind: rev[i][0], count: rev[i][1] });
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern lines to ids (one Map per case, shared by both texts).
  const ids = new Map();
  const A = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    A[i] = id;
  }
  const B = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const s = b[i];
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    B[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...anchoredRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
