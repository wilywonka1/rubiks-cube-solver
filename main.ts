// Rubik's Cube solver: Kociemba two-phase search, written for this entry.
//
// One run answers the whole set: for each /input/<id>/cube.txt (54 facelets,
// Kociemba order U R F D L B) it writes /output/<id>/solution.txt with a
// space-separated move string in the half-turn metric.
//
// Method: two-phase IDA* over coordinates (twist, flip, slice in phase 1;
// corner/edge permutation and parity in phase 2) with move and pruning
// tables generated at startup from the cubie move definitions. The search
// is run on six views of each cube — the cube itself, its inverse, and the
// two other choices of phase-1 axis, each normal and inverse — because the
// two-phase split favours some orientations over others, and the shortest
// solution found wins. All budgets are node counts, never the clock, so
// two executions on the same set write byte-identical outputs.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cubies
// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
const FACE_NAMES = 'URFDLB';
// The six clockwise quarter turns as cubie permutations / orientation deltas.
const TURN = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

class Cubie {
  cp: number[]; co: number[]; ep: number[]; eo: number[];
  constructor(src?: Cubie) {
    this.cp = src ? src.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = src ? src.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = src ? src.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = src ? src.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() { return new Cubie(this); }
  multiplyCorners(m: Cubie): this {
    const cp = new Array(8), co = new Array(8);
    for (let i = 0; i < 8; i++) { const f = m.cp[i]; cp[i] = this.cp[f]; co[i] = (this.co[f] + m.co[i]) % 3; }
    this.cp = cp; this.co = co; return this;
  }
  multiplyEdges(m: Cubie): this {
    const ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 12; i++) { const f = m.ep[i]; ep[i] = this.ep[f]; eo[i] = (this.eo[f] + m.eo[i]) % 2; }
    this.ep = ep; this.eo = eo; return this;
  }
  // Move numbering: face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
  turn(m: number): this {
    const face = TURN[(m / 3) | 0] as unknown as Cubie;
    for (let k = 0; k <= m % 3; k++) { this.multiplyCorners(face); this.multiplyEdges(face); }
    return this;
  }
  apply(moves: number[]): this { for (const m of moves) this.turn(m); return this; }
  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  inverse(): Cubie {
    const inv = new Cubie();
    for (let i = 0; i < 8; i++) inv.cp[this.cp[i]] = i;
    for (let i = 0; i < 8; i++) inv.co[this.cp[i]] = (3 - this.co[i]) % 3;
    for (let i = 0; i < 12; i++) inv.ep[this.ep[i]] = i;
    for (let i = 0; i < 12; i++) inv.eo[this.ep[i]] = this.eo[i];
    return inv;
  }
}

// Facelet layout (Kociemba net): facelet index = 9 * face + (n - 1).
const at = (face: string, n: number) => 9 * FACE_NAMES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [at('U', 9), at('R', 1), at('F', 3)], [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)], [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)], [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)], [at('D', 9), at('R', 9), at('B', 7)],
];
const EDGE_FACELET = [
  [at('U', 6), at('R', 2)], [at('U', 8), at('F', 2)], [at('U', 4), at('L', 2)], [at('U', 2), at('B', 2)],
  [at('D', 6), at('R', 8)], [at('D', 2), at('F', 8)], [at('D', 4), at('L', 8)], [at('D', 8), at('B', 8)],
  [at('F', 6), at('R', 4)], [at('F', 4), at('L', 6)], [at('B', 6), at('L', 4)], [at('B', 4), at('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_NAMES[i]) return null;
  const c = new Cubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][(ori + 1) % 3]], b = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === a && cc[2] === b);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_NAMES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ------------------------------------------------------- whole-cube views
// A view reorients the cube in space (and relabels colours so the centres
// stay home), which changes which axis phase 1 treats as the U/D axis.
const AXIS_DEF: Record<string, { n: number[]; r: number[]; d: number[] }> = {
  U: { n: [0, 1, 0], r: [1, 0, 0], d: [0, 0, 1] },
  D: { n: [0, -1, 0], r: [1, 0, 0], d: [0, 0, -1] },
  F: { n: [0, 0, 1], r: [1, 0, 0], d: [0, -1, 0] },
  B: { n: [0, 0, -1], r: [-1, 0, 0], d: [0, -1, 0] },
  R: { n: [1, 0, 0], r: [0, 0, -1], d: [0, -1, 0] },
  L: { n: [-1, 0, 0], r: [0, 0, 1], d: [0, -1, 0] },
};
type VecFn = (v: number[]) => number[];
const VIEWS: { apply: VecFn; unapply: VecFn }[] = [
  { apply: (v) => v.slice(), unapply: (v) => v.slice() },
  { apply: ([x, y, z]) => [-y, x, z], unapply: ([x, y, z]) => [y, -x, z] }, // R becomes U
  { apply: ([x, y, z]) => [x, -z, y], unapply: ([x, y, z]) => [x, z, -y] }, // F becomes U
];
function faceOfNormal(n: number[]): string {
  for (const f of FACE_NAMES) { const d = AXIS_DEF[f].n; if (d[0] === n[0] && d[1] === n[1] && d[2] === n[2]) return f; }
  throw new Error('bad normal');
}
function viewFacelets(s: string, view: { apply: VecFn }): string {
  const out = new Array<string>(54);
  for (const face of FACE_NAMES) {
    const def = AXIS_DEF[face];
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const pos = [0, 1, 2].map((i) => def.n[i] + def.r[i] * (col - 1) + def.d[i] * (row - 1));
      const n2 = view.apply(def.n), p2 = view.apply(pos);
      const f2 = faceOfNormal(n2), d2 = AXIS_DEF[f2];
      let col2 = 1, row2 = 1;
      for (let i = 0; i < 3; i++) { col2 += (p2[i] - n2[i]) * d2.r[i]; row2 += (p2[i] - n2[i]) * d2.d[i]; }
      const letter = s[9 * FACE_NAMES.indexOf(face) + row * 3 + col];
      out[9 * FACE_NAMES.indexOf(f2) + row2 * 3 + col2] = faceOfNormal(view.apply(AXIS_DEF[letter].n));
    }
  }
  return out.join('');
}
function viewMoveBack(m: number, view: { unapply: VecFn }): number {
  const face = FACE_NAMES[(m / 3) | 0];
  const orig = faceOfNormal(view.unapply(AXIS_DEF[face].n));
  return FACE_NAMES.indexOf(orig) * 3 + (m % 3);
}
function invertMoves(moves: number[]): number[] {
  return moves.slice().reverse().map((m) => { const p = m % 3; return m - p + (p === 1 ? 1 : p === 0 ? 2 : 0); });
}

// ------------------------------------------------------------- coordinates
const choose = (n: number, k: number): number => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const fact = (n: number): number => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
function rotL(a: number[], l: number, r: number) { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; }
function rotR(a: number[], l: number, r: number) { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; }

// Permutation coordinate over a subset of cubies (Kociemba's indexing).
function permCoord(corners: boolean, start: number, end: number, fromEnd = false) {
  const span = end - start, maxB = fact(span + 1), maxAll = corners ? 7 : 11;
  const key = corners ? 'cp' : 'ep';
  const our = new Array(span + 1).fill(0);
  return {
    set(cube: Cubie, index: number) {
      for (let i = 0; i <= span; i++) our[i] = i + start;
      let b = index % maxB, a = (index / maxB) | 0;
      const perm = (cube as unknown as Record<string, number[]>)[key];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= span; j++) { let k = b % (j + 1); b = (b / (j + 1)) | 0; while (k-- > 0) rotR(our, 0, j); }
      let x = span;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) { const cc = choose(maxAll - j, x + 1); if (a - cc >= 0) { perm[j] = our[span - x]; a -= cc; x--; } }
      } else {
        for (let j = maxAll; j >= 0; j--) { const cc = choose(j, x + 1); if (a - cc >= 0) { perm[j] = our[x]; a -= cc; x--; } }
      }
      return cube;
    },
    get(cube: Cubie): number {
      const perm = (cube as unknown as Record<string, number[]>)[key];
      for (let i = 0; i <= span; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += choose(maxAll - j, x + 1); our[span - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += choose(j, x + 1); our[x] = perm[j]; x++; }
      }
      for (let j = span; j >= 0; j--) { let k = 0; while (our[j] !== start + j) { rotL(our, 0, j); k++; } b = (j + 1) * b + k; }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube: Cubie, v: number) { let p = 0; for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; cube.co[i] = o; p += o; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
    get(cube: Cubie) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube: Cubie, v: number) { let p = 0; for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; cube.eo[i] = o; p += o; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
    get(cube: Cubie) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permCoord(true, 0, 5),
  URtoUL: permCoord(false, 0, 2),
  UBtoDF: permCoord(false, 3, 5),
  URtoDF: permCoord(false, 0, 5),
  FRtoBR: permCoord(false, 8, 11, true),
};
const cornerParity = (cube: Cubie): number => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables
const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T: Record<string, Int32Array | Uint8Array> & { ready?: boolean } = {};
function buildMoveTable(corners: boolean, coord: keyof typeof COORD, size: number): Int32Array {
  const table = new Int32Array(size * 18);
  const cube = new Cubie();
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        if (corners) cube.multiplyCorners(TURN[j] as unknown as Cubie); else cube.multiplyEdges(TURN[j] as unknown as Cubie);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      if (corners) cube.multiplyCorners(TURN[j] as unknown as Cubie); else cube.multiplyEdges(TURN[j] as unknown as Cubie);
    }
  }
  return table;
}
function buildPruning(size: number, moves: number[], next: (i: number, m: number) => number): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) { table[j] = depth + 1; done++; }
      }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(true, 'twist', N_TWIST);
  T.flip = buildMoveTable(false, 'flip', N_FLIP);
  T.FRtoBR = buildMoveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = buildMoveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = buildMoveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = buildMoveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = buildMoveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cubie(), b = new Cubie();
  for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
    COORD.URtoUL.set(a, x); COORD.UBtoDF.set(b, y);
    let bad = false;
    for (let i = 0; i < 8; i++) {
      if (a.ep[i] !== -1) {
        if (b.ep[i] !== -1) { bad = true; break; }
        b.ep[i] = a.ep[i];
      }
    }
    T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = buildPruning(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1, twist = (i / N_SLICE1) | 0;
    return (T.twist as Int32Array)[twist * 18 + m] * N_SLICE1 + (((T.FRtoBR as Int32Array)[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = buildPruning(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1, flip = (i / N_SLICE1) | 0;
    return (T.flip as Int32Array)[flip * 18 + m] * N_SLICE1 + (((T.FRtoBR as Int32Array)[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = buildPruning(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = (i / 2 / N_SLICE2) | 0;
    return ((T.URFtoDLF as Int32Array)[c * 18 + m] * N_SLICE2 + (T.FRtoBR as Int32Array)[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = buildPruning(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = (i / 2 / N_SLICE2) | 0;
    return ((T.URtoDF as Int32Array)[c * 18 + m] * N_SLICE2 + (T.FRtoBR as Int32Array)[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ------------------------------------------------------------------ search
// Two-phase IDA*: phase 1 reaches the subgroup <U, D, R2, F2, L2, B2>, then
// phase 2 finishes inside it. With first=true it returns the first solution
// of at most maxLength moves; otherwise it keeps looking for shorter ones
// until the node budget is spent, and returns the best found.
function solve(cube: Cubie, opts: { maxLength?: number; nodes?: number; first?: boolean } = {}): number[] | null {
  initTables();
  const maxLength = opts.maxLength ?? 22, nodeBudget = opts.nodes ?? Infinity, first = opts.first ?? false;
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube), slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube), urtoul0 = COORD.URtoUL.get(cube), ubtodf0 = COORD.UBtoDF.get(cube);
  const twistT = T.twist as Int32Array, flipT = T.flip as Int32Array, frT = T.FRtoBR as Int32Array;
  const urfT = T.URFtoDLF as Int32Array, urdfT = T.URtoDF as Int32Array, urulT = T.URtoUL as Int32Array, ubdfT = T.UBtoDF as Int32Array;
  const sTwist = T.sliceTwist as Uint8Array, sFlip = T.sliceFlip as Uint8Array;
  const sURF = T.sliceURFtoDLFParity as Uint8Array, sURDF = T.sliceURtoDFParity as Uint8Array, merge = T.merge as Int32Array;

  const path = new Int8Array(64);
  let best: number[] | null = null, bestLen = maxLength + 1, spent = 0, stop = false;
  const dist1 = (flip: number, twist: number, slice: number) => Math.max(sFlip[N_SLICE1 * flip + slice], sTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf: number, urftodlf: number, frtobr: number, parity: number) =>
    Math.max(sURDF[(N_SLICE2 * urtodf + frtobr) * 2 + parity], sURF[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth: number, togo: number, urtodf: number, urftodlf: number, frtobr: number, parity: number, last: number): boolean {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urdfT[urtodf * 18 + m], urfT[urftodlf * 18 + m], frT[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(d1: number) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0, urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = urfT[urftodlf * 18 + m]; frtobr = frT[frtobr * 18 + m]; parity = PARITY_MOVE[parity][m];
      urtoul = urulT[urtoul * 18 + m]; ubtodf = ubdfT[ubtodf * 18 + m];
    }
    const urtodf = merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    for (let d2 = dist2(urtodf, urftodlf, frtobr, parity); d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2)); bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }
  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[flip * 18 + m], twistT[twist * 18 + m], (frT[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

// Solve one cube: a guaranteed first solution, then node-budgeted
// improvement passes over the six views, each pass only accepting a
// strictly shorter solution. Cubes still long after the first round get
// one deeper polish round, since a single move saved is worth the most
// points exactly there.
const IMPROVE_NODES = 3_000_000;
const POLISH_NODES = 9_000_000;
function improve(cube: Cubie, facelets: string, best: number[], nodes: number): number[] {
  for (const view of VIEWS) {
    if (best.length <= 14) break;
    const vc = fromFacelets(viewFacelets(facelets, view));
    if (!vc) continue;
    for (const inv of [false, true]) {
      if (best.length <= 14) break;
      const target = inv ? vc.inverse() : vc;
      const found = solve(target, { maxLength: best.length - 1, nodes, first: false });
      if (!found) continue;
      const mapped = (inv ? invertMoves(found) : found).map((m) => viewMoveBack(m, view));
      // Safety: never replace the incumbent with a non-solution.
      if (mapped.length < best.length && cube.clone().apply(mapped).isSolved()) best = mapped;
    }
  }
  return best;
}
function solveCube(facelets: string): number[] {
  const cube = fromFacelets(facelets);
  if (!cube) return [];
  if (cube.isSolved()) return [];
  let best = solve(cube, { maxLength: 22, first: true });
  if (!best) best = solve(cube, { maxLength: 24, first: true });
  if (!best) return [];
  best = improve(cube, facelets, best, IMPROVE_NODES);
  // A deeper polish round only pays for the very longest incumbents; at
  // 20 moves it was measured to add seconds without shortening any of
  // the practice cubes, so the threshold sits at 21.
  if (best.length >= 21) best = improve(cube, facelets, best, POLISH_NODES);
  return best;
}

const moveName = (m: number) => FACE_NAMES[(m / 3) | 0] + (m % 3 === 1 ? '2' : m % 3 === 2 ? "'" : '');

// -------------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
