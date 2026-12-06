"use strict";

const ENGINE_NAME = "Nova";

const MATE = 30000;
const INF = 32000;
const MAXPLY = 96;

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const WHITE = 0, BLACK = 1;

const F_CAP = 1 << 17;
const F_EP = 2 << 17;
const F_CASTLE = 4 << 17;
const F_DP = 8 << 17;

const KNIGHT_D = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_D = [-17, -16, -15, -1, 1, 15, 16, 17];
const BISHOP_D = [-17, -15, 15, 17];
const ROOK_D = [-16, -1, 1, 16];

const VALUE = [0, 100, 320, 330, 500, 900, 0];

const board = new Int8Array(128);
let side = WHITE;
let castle = 0;
let ep = -1;
let half = 0;
const kingSq = [4, 116];
let hashLo = 0;
let hashHi = 0;

const stCap = new Int8Array(1024);
const stCastle = new Int8Array(1024);
const stEp = new Int16Array(1024);
const stHalf = new Int16Array(1024);
const stLo = new Int32Array(1024);
const stHi = new Int32Array(1024);
const stMove = new Int32Array(1024);
let sp = 0;

const CASTLE_MASK = new Int8Array(128).fill(15);
CASTLE_MASK[4] = 15 & ~3;
CASTLE_MASK[0] = 15 & ~2;
CASTLE_MASK[7] = 15 & ~1;
CASTLE_MASK[116] = 15 & ~12;
CASTLE_MASK[112] = 15 & ~8;
CASTLE_MASK[119] = 15 & ~4;

let seed = 0x2545f491 | 0;
function rnd() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
}
const zPieceLo = new Int32Array(16 * 128);
const zPieceHi = new Int32Array(16 * 128);
for (let i = 0; i < zPieceLo.length; i++) {
  zPieceLo[i] = rnd();
  zPieceHi[i] = rnd();
}
const zSideLo = rnd(), zSideHi = rnd();
const zCastleLo = new Int32Array(16), zCastleHi = new Int32Array(16);
for (let i = 0; i < 16; i++) {
  zCastleLo[i] = rnd();
  zCastleHi[i] = rnd();
}
const zEpLo = new Int32Array(8), zEpHi = new Int32Array(8);
for (let i = 0; i < 8; i++) {
  zEpLo[i] = rnd();
  zEpHi[i] = rnd();
}

function computeHash() {
  let lo = 0, hi = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) continue;
    const p = board[sq];
    if (p) {
      lo ^= zPieceLo[(p << 7) | sq];
      hi ^= zPieceHi[(p << 7) | sq];
    }
  }
  if (side === BLACK) { lo ^= zSideLo; hi ^= zSideHi; }
  lo ^= zCastleLo[castle]; hi ^= zCastleHi[castle];
  if (ep >= 0) { lo ^= zEpLo[ep & 7]; hi ^= zEpHi[ep & 7]; }
  hashLo = lo;
  hashHi = hi;
}

function attacked(sq, by) {
  const c = by << 3;
  let s;
  if (by === WHITE) {
    s = sq - 15; if (!(s & 0x88) && board[s] === P) return true;
    s = sq - 17; if (!(s & 0x88) && board[s] === P) return true;
  } else {
    s = sq + 15; if (!(s & 0x88) && board[s] === (P | 8)) return true;
    s = sq + 17; if (!(s & 0x88) && board[s] === (P | 8)) return true;
  }
  for (let i = 0; i < 8; i++) {
    s = sq + KNIGHT_D[i];
    if (!(s & 0x88) && board[s] === (N | c)) return true;
    s = sq + KING_D[i];
    if (!(s & 0x88) && board[s] === (K | c)) return true;
  }
  for (let i = 0; i < 4; i++) {
    let d = BISHOP_D[i];
    s = sq + d;
    while (!(s & 0x88)) {
      const p = board[s];
      if (p) {
        if (p === (B | c) || p === (Q | c)) return true;
        break;
      }
      s += d;
    }
    d = ROOK_D[i];
    s = sq + d;
    while (!(s & 0x88)) {
      const p = board[s];
      if (p) {
        if (p === (R | c) || p === (Q | c)) return true;
        break;
      }
      s += d;
    }
  }
  return false;
}

function gen(list, capsOnly) {
  let n = 0;
  const us = side;
  const c = us << 3;
  const fw = us === WHITE ? 16 : -16;
  const startRank = us === WHITE ? 1 : 6;
  const promoRank = us === WHITE ? 7 : 0;

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = board[sq];
    if (!p || (p & 8) !== c) continue;
    const t = p & 7;

    if (t === P) {
      let to = sq + fw;
      if (!(to & 0x88) && !board[to]) {
        if ((to >> 4) === promoRank) {
          list[n++] = sq | (to << 7) | (Q << 14);
          if (!capsOnly) {
            list[n++] = sq | (to << 7) | (R << 14);
            list[n++] = sq | (to << 7) | (B << 14);
            list[n++] = sq | (to << 7) | (N << 14);
          }
        } else if (!capsOnly) {
          list[n++] = sq | (to << 7);
          if ((sq >> 4) === startRank && !board[to + fw]) {
            list[n++] = sq | ((to + fw) << 7) | F_DP;
          }
        }
      }
      for (let k = -1; k <= 1; k += 2) {
        to = sq + fw + k;
        if (to & 0x88) continue;
        const tp = board[to];
        if (tp && (tp & 8) !== c) {
          if ((to >> 4) === promoRank) {
            list[n++] = sq | (to << 7) | (Q << 14) | F_CAP;
            if (!capsOnly) {
              list[n++] = sq | (to << 7) | (R << 14) | F_CAP;
              list[n++] = sq | (to << 7) | (B << 14) | F_CAP;
              list[n++] = sq | (to << 7) | (N << 14) | F_CAP;
            }
          } else {
            list[n++] = sq | (to << 7) | F_CAP;
          }
        } else if (!tp && to === ep) {
          list[n++] = sq | (to << 7) | F_CAP | F_EP;
        }
      }
    } else if (t === N || t === K) {
      const dirs = t === N ? KNIGHT_D : KING_D;
      for (let i = 0; i < 8; i++) {
        const to = sq + dirs[i];
        if (to & 0x88) continue;
        const tp = board[to];
        if (!tp) {
          if (!capsOnly) list[n++] = sq | (to << 7);
        } else if ((tp & 8) !== c) {
          list[n++] = sq | (to << 7) | F_CAP;
        }
      }
    } else {
      const dirs = t === B ? BISHOP_D : t === R ? ROOK_D : KING_D;
      const cnt = t === Q ? 8 : 4;
      for (let i = 0; i < cnt; i++) {
        const d = dirs[i];
        let to = sq + d;
        while (!(to & 0x88)) {
          const tp = board[to];
          if (!tp) {
            if (!capsOnly) list[n++] = sq | (to << 7);
          } else {
            if ((tp & 8) !== c) list[n++] = sq | (to << 7) | F_CAP;
            break;
          }
          to += d;
        }
      }
    }
  }

  if (!capsOnly) {
    if (us === WHITE) {
      if (board[4] === K) {
        if ((castle & 1) && board[7] === R && !board[5] && !board[6] &&
            !attacked(4, BLACK) && !attacked(5, BLACK) && !attacked(6, BLACK)) {
          list[n++] = 4 | (6 << 7) | F_CASTLE;
        }
        if ((castle & 2) && board[0] === R && !board[1] && !board[2] && !board[3] &&
            !attacked(4, BLACK) && !attacked(3, BLACK) && !attacked(2, BLACK)) {
          list[n++] = 4 | (2 << 7) | F_CASTLE;
        }
      }
    } else if (board[116] === (K | 8)) {
      if ((castle & 4) && board[119] === (R | 8) && !board[117] && !board[118] &&
          !attacked(116, WHITE) && !attacked(117, WHITE) && !attacked(118, WHITE)) {
        list[n++] = 116 | (118 << 7) | F_CASTLE;
      }
      if ((castle & 8) && board[112] === (R | 8) && !board[113] && !board[114] && !board[115] &&
          !attacked(116, WHITE) && !attacked(115, WHITE) && !attacked(114, WHITE)) {
        list[n++] = 116 | (114 << 7) | F_CASTLE;
      }
    }
  }
  return n;
}

function make(m) {
  const from = m & 127;
  const to = (m >> 7) & 127;
  const promo = (m >> 14) & 7;
  const fl = m >> 17;
  const pc = board[from];
  const t = pc & 7;
  const us = side;

  stLo[sp] = hashLo; stHi[sp] = hashHi;
  stCastle[sp] = castle; stEp[sp] = ep; stHalf[sp] = half; stMove[sp] = m;

  if (ep >= 0) { hashLo ^= zEpLo[ep & 7]; hashHi ^= zEpHi[ep & 7]; }

  let cap = board[to];
  if (fl & 2) {
    const csq = to + (us === WHITE ? -16 : 16);
    cap = board[csq];
    board[csq] = 0;
    hashLo ^= zPieceLo[(cap << 7) | csq];
    hashHi ^= zPieceHi[(cap << 7) | csq];
  } else if (cap) {
    hashLo ^= zPieceLo[(cap << 7) | to];
    hashHi ^= zPieceHi[(cap << 7) | to];
  }
  stCap[sp] = cap;

  half = (t === P || cap) ? 0 : half + 1;

  board[from] = 0;
  const np = promo ? (promo | (us << 3)) : pc;
  board[to] = np;
  hashLo ^= zPieceLo[(pc << 7) | from] ^ zPieceLo[(np << 7) | to];
  hashHi ^= zPieceHi[(pc << 7) | from] ^ zPieceHi[(np << 7) | to];

  if (fl & 4) {
    let rf, rt;
    if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
    const rook = board[rf];
    board[rf] = 0;
    board[rt] = rook;
    hashLo ^= zPieceLo[(rook << 7) | rf] ^ zPieceLo[(rook << 7) | rt];
    hashHi ^= zPieceHi[(rook << 7) | rf] ^ zPieceHi[(rook << 7) | rt];
  }

  if (t === K) kingSq[us] = to;

  hashLo ^= zCastleLo[castle]; hashHi ^= zCastleHi[castle];
  castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
  hashLo ^= zCastleLo[castle]; hashHi ^= zCastleHi[castle];

  if (fl & 8) {
    ep = (from + to) >> 1;
    hashLo ^= zEpLo[ep & 7]; hashHi ^= zEpHi[ep & 7];
  } else {
    ep = -1;
  }

  side ^= 1;
  hashLo ^= zSideLo; hashHi ^= zSideHi;
  sp++;
}

function unmake() {
  sp--;
  const m = stMove[sp];
  const from = m & 127;
  const to = (m >> 7) & 127;
  const promo = (m >> 14) & 7;
  const fl = m >> 17;
  side ^= 1;
  const us = side;
  const cap = stCap[sp];

  const pc = promo ? (P | (us << 3)) : board[to];
  board[from] = pc;
  if (fl & 2) {
    board[to] = 0;
    board[to + (us === WHITE ? -16 : 16)] = cap;
  } else {
    board[to] = cap;
  }

  if (fl & 4) {
    let rf, rt;
    if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
    board[rf] = board[rt];
    board[rt] = 0;
  }

  if ((pc & 7) === K) kingSq[us] = from;

  castle = stCastle[sp];
  ep = stEp[sp];
  half = stHalf[sp];
  hashLo = stLo[sp];
  hashHi = stHi[sp];
}

function makeNull() {
  stLo[sp] = hashLo; stHi[sp] = hashHi;
  stCastle[sp] = castle; stEp[sp] = ep; stHalf[sp] = half; stMove[sp] = 0;
  if (ep >= 0) { hashLo ^= zEpLo[ep & 7]; hashHi ^= zEpHi[ep & 7]; }
  ep = -1;
  half++;
  side ^= 1;
  hashLo ^= zSideLo; hashHi ^= zSideHi;
  sp++;
}

function unmakeNull() {
  sp--;
  side ^= 1;
  castle = stCastle[sp];
  ep = stEp[sp];
  half = stHalf[sp];
  hashLo = stLo[sp];
  hashHi = stHi[sp];
}

function repeated() {
  const lim = Math.max(0, sp - half);
  for (let i = sp - 2; i >= lim; i -= 2) {
    if (stLo[i] === hashLo && stHi[i] === hashHi) return true;
  }
  return false;
}

const PST = [
  null,
  [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
];
const KING_MG = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
];
const KING_EG = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];
const PHASE = [0, 0, 1, 1, 2, 4, 0];

function evaluate() {
  let sc = 0;
  let phase = 0;
  let kmg = 0, keg = 0;
  let wb = 0, bb = 0;
  let pawns = 0, majors = 0, minors = 0;

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = board[sq];
    if (!p) continue;
    const t = p & 7;
    const white = !(p & 8);
    const idx = white ? (((7 - (sq >> 4)) << 3) | (sq & 7)) : (((sq >> 4) << 3) | (sq & 7));
    if (t === K) {
      if (white) { kmg += KING_MG[idx]; keg += KING_EG[idx]; }
      else { kmg -= KING_MG[idx]; keg -= KING_EG[idx]; }
      continue;
    }
    const v = VALUE[t] + PST[t][idx];
    sc += white ? v : -v;
    phase += PHASE[t];
    if (t === P) pawns++;
    else if (t === R || t === Q) majors++;
    else minors++;
    if (t === B) { if (white) wb++; else bb++; }
  }

  if (!pawns && !majors && minors <= 1) return 0;

  if (wb >= 2) sc += 30;
  if (bb >= 2) sc -= 30;
  if (phase > 24) phase = 24;
  sc += Math.round((kmg * phase + keg * (24 - phase)) / 24);

  return (side === WHITE ? sc : -sc) + 10;
}

function hasPieces(s) {
  const c = s << 3;
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = board[sq];
    if (p && (p & 8) === c) {
      const t = p & 7;
      if (t !== P && t !== K) return true;
    }
  }
  return false;
}

const TT_BITS = 20;
const TT_MASK = (1 << TT_BITS) - 1;
const ttLo = new Int32Array(1 << TT_BITS);
const ttHi = new Int32Array(1 << TT_BITS);
const ttMv = new Int32Array(1 << TT_BITS);
const ttSc = new Int32Array(1 << TT_BITS);
const ttDp = new Int8Array(1 << TT_BITS);
const ttFl = new Int8Array(1 << TT_BITS);

const lists = [];
const scores = [];
for (let i = 0; i < MAXPLY + 4; i++) {
  lists.push(new Int32Array(256));
  scores.push(new Int32Array(256));
}
const killers = new Int32Array((MAXPLY + 4) * 2);
const historyTbl = new Int32Array(2 * 128 * 128);

let nodes = 0;
let stopped = false;
let startTime = 0;
let timeLimit = 0;

function checkTime() {
  if (performance.now() - startTime >= timeLimit) stopped = true;
}

function scoreMoves(list, sc, n, ply, ttMove, capsOnly) {
  for (let i = 0; i < n; i++) {
    const m = list[i];
    let s;
    if (m === ttMove) {
      s = 1000000;
    } else if (m & F_CAP) {
      const victim = (m & F_EP) ? P : (board[(m >> 7) & 127] & 7);
      const attacker = board[m & 127] & 7;
      s = 100000 + victim * 10 - attacker + (((m >> 14) & 7) ? 50 : 0);
    } else if ((m >> 14) & 7) {
      s = 90000 + ((m >> 14) & 7);
    } else if (!capsOnly && m === killers[ply * 2]) {
      s = 80000;
    } else if (!capsOnly && m === killers[ply * 2 + 1]) {
      s = 79000;
    } else {
      s = historyTbl[(side << 14) | ((m & 127) << 7) | ((m >> 7) & 127)];
    }
    sc[i] = s;
  }
}

function pick(list, sc, i, n) {
  let best = i;
  for (let j = i + 1; j < n; j++) if (sc[j] > sc[best]) best = j;
  if (best !== i) {
    const m = list[i]; list[i] = list[best]; list[best] = m;
    const s = sc[i]; sc[i] = sc[best]; sc[best] = s;
  }
}

function qsearch(alpha, beta, ply) {
  if ((++nodes & 1023) === 0) checkTime();
  if (stopped) return 0;
  if (ply >= MAXPLY) return evaluate();

  const stand = evaluate();
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;

  const list = lists[ply], sc = scores[ply];
  const n = gen(list, true);
  scoreMoves(list, sc, n, ply, 0, true);

  for (let i = 0; i < n; i++) {
    pick(list, sc, i, n);
    const m = list[i];
    if (!((m >> 14) & 7)) {
      const victim = (m & F_EP) ? P : (board[(m >> 7) & 127] & 7);
      if (stand + VALUE[victim] + 200 < alpha) continue;
    }
    const mover = side;
    make(m);
    if (attacked(kingSq[mover], mover ^ 1)) { unmake(); continue; }
    const score = -qsearch(-beta, -alpha, ply + 1);
    unmake();
    if (stopped) return 0;
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function search(depth, alpha, beta, ply, nullOk) {
  if ((++nodes & 1023) === 0) checkTime();
  if (stopped) return 0;
  if (ply >= MAXPLY) return evaluate();
  if (half >= 100 || repeated()) return 0;

  alpha = Math.max(alpha, -MATE + ply);
  beta = Math.min(beta, MATE - ply - 1);
  if (alpha >= beta) return alpha;

  const pv = beta - alpha > 1;
  const inCheck = attacked(kingSq[side], side ^ 1);
  if (inCheck) depth++;
  if (depth <= 0) return qsearch(alpha, beta, ply);

  const idx = hashLo & TT_MASK;
  let ttMove = 0;
  if (ttLo[idx] === hashLo && ttHi[idx] === hashHi) {
    ttMove = ttMv[idx];
    if (!pv && ttDp[idx] >= depth) {
      let s = ttSc[idx];
      if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
      const f = ttFl[idx];
      if (f === 0 || (f === 1 && s >= beta) || (f === 2 && s <= alpha)) return s;
    }
  }

  if (nullOk && !pv && !inCheck && depth >= 3 && hasPieces(side)) {
    makeNull();
    const r = 2 + (depth >= 6 ? 1 : 0);
    const s = -search(depth - 1 - r, -beta, -beta + 1, ply + 1, false);
    unmakeNull();
    if (stopped) return 0;
    if (s >= beta) return s >= MATE - 200 ? beta : s;
  }

  const list = lists[ply], sc = scores[ply];
  const n = gen(list, false);
  scoreMoves(list, sc, n, ply, ttMove, false);

  const origAlpha = alpha;
  let best = -INF;
  let bestMove = 0;
  let legal = 0;

  for (let i = 0; i < n; i++) {
    pick(list, sc, i, n);
    const m = list[i];
    const mover = side;
    make(m);
    if (attacked(kingSq[mover], mover ^ 1)) { unmake(); continue; }
    legal++;

    const quiet = !(m & F_CAP) && !((m >> 14) & 7);
    const givesCheck = attacked(kingSq[side], mover);
    let score;

    if (legal === 1) {
      score = -search(depth - 1, -beta, -alpha, ply + 1, true);
    } else {
      let red = 0;
      if (depth >= 3 && legal > 3 && quiet && !inCheck && !givesCheck &&
          m !== killers[ply * 2] && m !== killers[ply * 2 + 1]) {
        red = legal > 8 ? 2 : 1;
        if (red > depth - 2) red = depth - 2;
      }
      score = -search(depth - 1 - red, -alpha - 1, -alpha, ply + 1, true);
      if (score > alpha && red > 0) score = -search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
      if (score > alpha && score < beta) score = -search(depth - 1, -beta, -alpha, ply + 1, true);
    }
    unmake();
    if (stopped) return 0;

    if (score > best) {
      best = score;
      bestMove = m;
      if (score > alpha) {
        alpha = score;
        if (score >= beta) {
          if (quiet) {
            if (killers[ply * 2] !== m) {
              killers[ply * 2 + 1] = killers[ply * 2];
              killers[ply * 2] = m;
            }
            historyTbl[(mover << 14) | ((m & 127) << 7) | ((m >> 7) & 127)] += depth * depth;
          }
          break;
        }
      }
    }
  }

  if (!legal) return inCheck ? -MATE + ply : 0;

  let s = best;
  if (s > MATE - 200) s += ply; else if (s < -MATE + 200) s -= ply;
  ttLo[idx] = hashLo;
  ttHi[idx] = hashHi;
  ttMv[idx] = bestMove;
  ttSc[idx] = s;
  ttDp[idx] = depth;
  ttFl[idx] = best >= beta ? 1 : best > origAlpha ? 0 : 2;
  return best;
}

function legalMoves() {
  const list = new Int32Array(256);
  const n = gen(list, false);
  const out = [];
  for (let i = 0; i < n; i++) {
    const mover = side;
    make(list[i]);
    if (!attacked(kingSq[mover], mover ^ 1)) out.push(list[i]);
    unmake();
  }
  return out;
}

function uci(m) {
  const f = m & 127, t = (m >> 7) & 127, p = (m >> 14) & 7;
  return "abcdefgh"[f & 7] + ((f >> 4) + 1) + "abcdefgh"[t & 7] + ((t >> 4) + 1) +
    (p ? "  nbrq"[p] : "");
}

function gaussian() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function scoreText(s) {
  if (s > MATE - 200) return "mate " + ((MATE - s + 1) >> 1);
  if (s < -MATE + 200) return "mate -" + ((MATE + s + 1) >> 1);
  return "cp " + s;
}

function think(movetime, maxDepth, skill) {
  const moves = legalMoves();
  if (!moves.length) return 0;
  if (moves.length === 1) return moves[0];

  startTime = performance.now();
  timeLimit = Math.max(20, movetime - 25);
  stopped = false;
  nodes = 0;
  killers.fill(0);
  historyTbl.fill(0);

  const depthCap = skill >= 20 ? maxDepth : Math.min(maxDepth, 1 + Math.floor(skill * 0.45));
  const rootList = moves.slice();
  let best = rootList[0];

  for (let depth = 1; depth <= depthCap; depth++) {
    let alpha = -INF;
    let iterBest = 0;
    let iterScore = -INF;
    let reachedFirst = false;

    for (let i = 0; i < rootList.length; i++) {
      const m = rootList[i];
      const mover = side;
      make(m);
      let score;
      if (i === 0) {
        score = -search(depth - 1, -INF, -alpha, 1, true);
      } else {
        score = -search(depth - 1, -alpha - 1, -alpha, 1, true);
        if (score > alpha && !stopped) score = -search(depth - 1, -INF, -alpha, 1, true);
      }
      unmake();
      if (stopped) break;
      if (i === 0) reachedFirst = true;
      if (i === 0 || score > alpha) {
        alpha = score;
        iterBest = m;
        iterScore = score;
      }
    }

    if (iterBest && (reachedFirst || !stopped)) {
      best = iterBest;
      const at = rootList.indexOf(iterBest);
      if (at > 0) { rootList.splice(at, 1); rootList.unshift(iterBest); }
    }
    if (stopped) break;

    out("info depth " + depth + " score " + scoreText(iterScore) + " nodes " + nodes +
      " time " + Math.round(performance.now() - startTime) + " pv " + uci(best));
    if (Math.abs(iterScore) > MATE - 200) break;
  }

  if (skill < 20 && !stopped) {
    const d = Math.max(0, depthCap - 1);
    const sigma = (20 - skill) * 14;
    let bestNoisy = -Infinity;
    let pickMove = best;
    for (const m of rootList) {
      make(m);
      const s = -search(d, -INF, INF, 1, true);
      unmake();
      if (stopped) { pickMove = best; break; }
      const noisy = s + gaussian() * sigma;
      if (noisy > bestNoisy) { bestNoisy = noisy; pickMove = m; }
    }
    best = pickMove;
  }
  return best;
}

function setFen(fen) {
  board.fill(0);
  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split("/");
  const map = { p: P, n: N, b: B, r: R, q: Q, k: K };
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") { f += parseInt(ch, 10); continue; }
      const lower = ch.toLowerCase();
      const black = ch === lower;
      const sq = (7 - r) * 16 + f;
      board[sq] = map[lower] | (black ? 8 : 0);
      if (map[lower] === K) kingSq[black ? BLACK : WHITE] = sq;
      f++;
    }
  }
  side = parts[1] === "b" ? BLACK : WHITE;
  castle = 0;
  const cs = parts[2] || "-";
  if (cs.includes("K")) castle |= 1;
  if (cs.includes("Q")) castle |= 2;
  if (cs.includes("k")) castle |= 4;
  if (cs.includes("q")) castle |= 8;
  ep = -1;
  if (parts[3] && parts[3] !== "-") ep = (parseInt(parts[3][1], 10) - 1) * 16 + (parts[3].charCodeAt(0) - 97);
  half = parseInt(parts[4], 10) || 0;
  sp = 0;
  computeHash();
}

function clearHash() {
  ttLo.fill(0); ttHi.fill(0); ttMv.fill(0); ttSc.fill(0); ttDp.fill(0); ttFl.fill(0);
  historyTbl.fill(0);
}

function perft(depth) {
  if (depth === 0) return 1;
  const list = new Int32Array(256);
  const n = gen(list, false);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const mover = side;
    make(list[i]);
    if (!attacked(kingSq[mover], mover ^ 1)) total += perft(depth - 1);
    unmake();
  }
  return total;
}

let skillLevel = 20;

let out = (line) => {
  if (typeof postMessage === "function") postMessage(line);
  else console.log(line);
};

function handle(cmd) {
  const parts = cmd.trim().split(/\s+/);
  switch (parts[0]) {
    case "uci":
      out("id name " + ENGINE_NAME);
      out("uciok");
      break;
    case "isready":
      out("readyok");
      break;
    case "ucinewgame":
      clearHash();
      break;
    case "setoption": {
      const ni = parts.indexOf("name");
      const vi = parts.indexOf("value");
      if (ni < 0 || vi < 0) break;
      const name = parts.slice(ni + 1, vi).join(" ").toLowerCase();
      const value = parts.slice(vi + 1).join(" ");
      if (name === "skill level") skillLevel = Math.max(0, Math.min(20, parseInt(value, 10) || 0));
      break;
    }
    case "position": {
      let i = 1;
      if (parts[i] === "startpos") {
        setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
        i++;
      } else if (parts[i] === "fen") {
        const end = parts.indexOf("moves");
        const fenParts = parts.slice(i + 1, end < 0 ? parts.length : end);
        setFen(fenParts.join(" "));
        i = end < 0 ? parts.length : end;
      }
      if (parts[i] === "moves") {
        for (let k = i + 1; k < parts.length; k++) {
          const mv = legalMoves().find((x) => uci(x) === parts[k]);
          if (!mv) break;
          make(mv);
        }
      }
      break;
    }
    case "go": {
      let movetime = 1000;
      let depth = 64;
      for (let i = 1; i < parts.length; i++) {
        if (parts[i] === "movetime") movetime = parseInt(parts[i + 1], 10) || 1000;
        if (parts[i] === "depth") { depth = parseInt(parts[i + 1], 10) || 64; movetime = 3600000; }
      }
      const m = think(movetime, Math.min(depth, MAXPLY - 8), skillLevel);
      out("bestmove " + (m ? uci(m) : "(none)"));
      break;
    }
    default:
      break;
  }
}

if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof window === "undefined") {
  self.onmessage = (e) => handle(String(e.data));
}

if (typeof module !== "undefined") {
  module.exports = { handle, perft, setFen, legalMoves, uci, setOut: (f) => { out = f; } };
}