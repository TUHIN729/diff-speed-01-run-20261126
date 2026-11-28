// Linehawk — a faster drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly what makefun-diff 1.0.0's diffPatch returns for
// { old, new }: make.fun's own patch of the two texts, as one JSON string.
// The rule it reproduces, line for line, is the one stated in the house
// baseline's vendor header: lines cut after every "\n" only; the common
// prefix of lines kept, then the common suffix of what is left; between them
// Myers's greedy search from the first lines, keeping on each diagonal the
// path reaching furthest into the old text, and when a deletion and an
// insertion reach the same point the deletion's path wins; no move past
// either text's end; no edge-diagonal pruning; every run of equal lines
// followed as far as it goes; the first path to reach both ends is the
// script. The patch format, hunk grouping (3 kept lines of context, runs at
// most 6 kept lines apart share a hunk) and the "%" marker for a line with
// no trailing newline are reproduced exactly.
//
// How it is faster: lines are interned once to integer ids — the raw pieces
// text.split('\n') returns, never concatenated, so no string is built per
// line — with one id map for newline-terminated lines and one for the bare
// last line of a text (a line's newline presence is part of its identity),
// so every comparison in the search is an int comparison. The Myers search
// runs on Int32Array V-vectors — one small vector per edit distance d,
// holding the furthest old-lines-consumed on each diagonal plus one (0
// meaning no path reaches it, so no vector needs clearing) — with no object
// allocated per diagonal per d, and the path is recovered afterwards by
// walking the stored V snapshots back down, replaying the vendor's
// tie-break at every step, so the recovered script is the vendor's script,
// not merely an equally short one.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * The runs of the edit script of the trimmed middle: [kind, count] in order,
 * kind 0 = kept, 1 = deleted, 2 = inserted. A and B hold the interned ids of
 * the old and new texts' lines; the middle is A[a0 .. a0+n), B[b0 .. b0+m).
 * This is the vendor's search, step for step: for d = 0, 1, ... and each
 * diagonal k = x - y from -d to d in steps of 2, the furthest point a path
 * of d edits reaches on k is one old line past the furthest (d-1) point on
 * k - 1 (a deletion) or one new line past the furthest (d-1) point on
 * k + 1 (an insertion), whichever lies further into the old text, the
 * deletion when both reach one point; a move past the end of either text is
 * no candidate; from that point the path follows every equal line as far as
 * it goes; the first path to reach both ends is the script.
 */
function myersRuns(A, B, a0, b0, n, m) {
  if (n === 0 && m === 0) return [];
  // V snapshots: snaps[d] is an Int32Array of length 2d+1, index (k + d) / 2,
  // holding the furthest old-lines-consumed x on diagonal k after d edits
  // and its snake, plus one (0 when no path reaches that diagonal).
  const snaps = [];
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[a0 + x] === B[b0 + y]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(1);
  v0[0] = x + 1;
  snaps.push(v0);
  let D = -1;
  let kFinal = 0;
  if (x < n || y < m) {
    outer: for (let d = 1; d <= n + m; d++) {
      const prev = snaps[d - 1];
      const plen = prev.length;
      const cur = new Int32Array(2 * d + 1);
      let k = -d;
      for (let j = 0; j <= d; j++, k += 2) {
        const xd = j > 0 ? prev[j - 1] : 0;
        const xr = j < plen ? prev[j] : 0;
        const canDel = ((xd - 1) >>> 0) < n;
        const canIns = xr !== 0 && xr <= m + 1 + k;
        if (!canDel && !canIns) continue;
        const byDel = canDel ? xd - 1 : -2;
        const byIns = canIns ? xr - 2 : -2;
        let xx = byDel >= byIns ? xd : xr - 1;
        let yy = xx - k;
        if (xx < n && yy < m) {
          while (A[a0 + xx] === B[b0 + yy]) {
            xx++;
            yy++;
            if (xx === n || yy === m) break;
          }
        }
        cur[j] = xx + 1;
        if (xx === n && yy === m) {
          D = d;
          kFinal = k;
          snaps.push(cur);
          break outer;
        }
      }
      snaps.push(cur);
    }
  } else {
    D = 0;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the snapshots back down, replaying the vendor's choice at each d:
  // the deletion when it reaches at least as far into the old text as the
  // insertion, else the insertion. Each step contributes one edit and the
  // snake that followed it.
  const segs = [];
  let k = kFinal;
  let xPost = snaps[D][(k + D) >> 1] - 1;
  for (let d = D; d >= 1; d--) {
    const prev = snaps[d - 1];
    const j = (k + d) >> 1;
    const sd = j > 0 ? prev[j - 1] : 0;
    const sr = j < prev.length ? prev[j] : 0;
    const xDown = sd === 0 ? -1 : sd - 1;
    const xRight = sr === 0 ? -1 : sr - 1;
    const canDel = xDown >= 0 && xDown < n;
    const canIns = xRight >= 0 && xRight - k <= m;
    const byDel = canDel ? xDown : -2;
    const byIns = canIns ? xRight - 1 : -2;
    let xPre;
    let del;
    if (byDel >= byIns) {
      xPre = xDown + 1;
      del = true;
    } else {
      xPre = xRight;
      del = false;
    }
    const keep = xPost - xPre;
    if (keep > 0) segs.push([KEEP, keep]);
    segs.push([del ? DELETE : INSERT, 1]);
    k = del ? k - 1 : k + 1;
    xPost = del ? xDown : xRight;
  }
  if (xPost > 0) segs.push([KEEP, xPost]);

  // Reverse and merge adjacent runs of one kind.
  const runs = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === s[0]) last[1] += s[1];
    else runs.push([s[0], s[1]]);
  }
  return runs;
}

/**
 * A line as the patch writes it: its op, the line's text, a newline, and "%"
 * on a line of its own when the line had none. `part` is the line without
 * its "\n"; `hasNL` says whether the line ends its text with one.
 */
function written(op, part, hasNL) {
  return hasNL ? op + part + '\n' : op + part + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Lines: a text is cut after every "\n"; a last line with no "\n" is a
  // line too. split gives the pieces; the last piece is "" exactly when the
  // text ends with "\n" (or the text is empty), and is not a line then.
  const ap = input.old.split('\n');
  const bp = input.new.split('\n');
  const aLast = ap.length - 1;
  const bLast = bp.length - 1;
  const n = aLast + (ap[aLast] !== '' ? 1 : 0);
  const m = bLast + (bp[bLast] !== '' ? 1 : 0);
  const aEndsNL = ap[aLast] === '';
  const bEndsNL = bp[bLast] === '';

  // Intern both texts' lines to integer ids. Two maps: one for lines that
  // end with "\n", one for a bare last line, because a line's newline
  // presence is part of its identity — "foo" with no newline is not the
  // line "foo\n". Only a text's last line can be bare.
  const idsNL = new Map();
  const idsBare = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = ap[i];
    const bare = i === n - 1 && !aEndsNL;
    const map = bare ? idsBare : idsNL;
    let id = map.get(s);
    if (id === undefined) {
      id = nextId++;
      map.set(s, id);
    }
    A[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const s = bp[j];
    const bare = j === m - 1 && !bEndsNL;
    const map = bare ? idsBare : idsNL;
    let id = map.get(s);
    if (id === undefined) {
      id = nextId++;
      map.set(s, id);
    }
    B[j] = id;
  }

  // The common prefix, then the common suffix of what is left, on ids.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  };
  push(KEEP, prefix);
  for (const r of myersRuns(A, B, prefix, prefix, n - prefix - suffix, m - prefix - suffix)) push(r[0], r[1]);
  push(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r[0] === KEEP) {
      o += r[1];
      p += r[1];
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r[0] === DELETE) {
      c.dels += r[1];
      o += r[1];
      deleted += r[1];
    } else {
      c.ins += r[1];
      p += r[1];
      inserted += r[1];
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const aHasNL = (i) => i < n - 1 || aEndsNL;
  const bHasNL = (j) => j < m - 1 || bEndsNL;
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', ap[at], aHasNL(at)));
      for (let i = 0; i < c.dels; i++) out.push(written('-', ap[c.o + i], aHasNL(c.o + i)));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bp[c.p + i], bHasNL(c.p + i)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', ap[at], aHasNL(at)));
  }
  return out.join('');
}
