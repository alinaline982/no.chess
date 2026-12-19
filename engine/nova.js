/*
 * Nova chess engine
 * Copyright (c) Nova
 * SPDX-License-Identifier: CC-BY-SA-4.0
 *
 * Licensed under the Creative Commons Attribution-ShareAlike 4.0
 * International License. See LICENSE-NOVA in this folder, or
 * https://creativecommons.org/licenses/by-sa/4.0/
 */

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

const stCap = new Int8Array(2048);
const stCastle = new Int8Array(2048);
const stEp = new Int16Array(2048);
const stHalf = new Int16Array(2048);
const stLo = new Int32Array(2048);
const stHi = new Int32Array(2048);
const stMove = new Int32Array(2048);
const stPc = new Int8Array(2048);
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
    stCastle[sp] = castle; stEp[sp] = ep; stHalf[sp] = half; stMove[sp] = m; stPc[sp] = board[from];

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

const MG_PST = [null,
    [0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0],
    [-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23],
    [-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21],
    [32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26],
    [-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50],
    [-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14],
];
const EG_PST = [null,
    [0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0],
    [-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64],
    [-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17],
    [13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20],
    [-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41],
    [-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43],
];
const PHASE = [0, 0, 1, 1, 2, 4, 0];

const VAL_MG = [0, 82, 337, 365, 477, 1025, 0];
const VAL_EG = [0, 94, 281, 297, 512, 936, 0];
const SEEV = [0, 100, 320, 330, 500, 900, 20000];
const PASS_MG = [0, 0, 6, 12, 22, 40, 68, 0];
const PASS_EG = [0, 0, 12, 24, 46, 80, 125, 0];
const ATK_W = [0, 0, 2, 2, 3, 5, 0];

const wPF = new Int8Array(10), bPF = new Int8Array(10);
const wMin = new Int8Array(10), bMax = new Int8Array(10);
const pawnSqs = [new Int16Array(64), new Int16Array(64)];
const rookSqs = [new Int16Array(64), new Int16Array(64)];

function shieldScore(ksq, white) {
    const kr = ksq >> 4, kf = ksq & 7;
    if (white ? kr > 1 : kr < 6) return 0;
    const fw = white ? 16 : -16;
    const pawn = white ? P : (P | 8);
    let s = 0;
    for (let f = Math.max(0, kf - 1); f <= Math.min(7, kf + 1); f++) {
        const base = (kr << 4) | f;
        if (board[base + fw] === pawn) s += 10;
        else if (board[base + 2 * fw] === pawn) s += 5;
        else s -= 10;
        if (white ? !wPF[f + 1] : !bPF[f + 1]) s -= 8;
    }
    return s;
}

const EV_BITS = 16, EV_MASK = (1 << EV_BITS) - 1;
const evLo = new Int32Array(1 << EV_BITS), evHi = new Int32Array(1 << EV_BITS), evSc = new Int16Array(1 << EV_BITS);
function evaluate() {
    const i = hashLo & EV_MASK;
    if (evLo[i] === hashLo && evHi[i] === hashHi) return evSc[i];
    const v = evalRaw();
    evLo[i] = hashLo; evHi[i] = hashHi; evSc[i] = v;
    return v;
}
function dist(a, b) { return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 4) - (b >> 4))); }

function evalRaw() {
    let mg = 0, eg = 0, phase = 0;
    let wb = 0, bb = 0, pawns = 0, majors = 0, minors = 0;
    let nwp = 0, nbp = 0, nwr = 0, nbr = 0;
    let wUnits = 0, bUnits = 0, wAtt = 0, bAtt = 0;
    wPF.fill(0); bPF.fill(0); wMin.fill(8); bMax.fill(-1);
    const wk = kingSq[WHITE], bk = kingSq[BLACK];
    const wkx = wk & 7, wky = wk >> 4, bkx = bk & 7, bky = bk >> 4;

    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        const p = board[sq];
        if (!p) continue;
        const t = p & 7;
        const white = !(p & 8);
        const rank = sq >> 4, file = sq & 7;
        const idx = white ? (((7 - rank) << 3) | file) : ((rank << 3) | file);
        if (t === K) {
            if (white) { mg += MG_PST[K][idx]; eg += EG_PST[K][idx]; }
            else { mg -= MG_PST[K][idx]; eg -= EG_PST[K][idx]; }
            continue;
        }
        let vm = VAL_MG[t] + MG_PST[t][idx];
        let ve = VAL_EG[t] + EG_PST[t][idx];
        if (t === P) {
            pawns++;
            const a1 = board[sq + (white ? 15 : -15)], a2 = board[sq + (white ? 17 : -17)];
            if (a1 && ((a1 ^ p) & 8) && (a1 & 7) > P && (a1 & 7) < K) { vm += 30; ve += 25; }
            if (a2 && ((a2 ^ p) & 8) && (a2 & 7) > P && (a2 & 7) < K) { vm += 30; ve += 25; }
            if (white) {
                pawnSqs[0][nwp++] = sq; wPF[file + 1]++;
                if (rank < wMin[file + 1]) wMin[file + 1] = rank;
            } else {
                pawnSqs[1][nbp++] = sq; bPF[file + 1]++;
                if (rank > bMax[file + 1]) bMax[file + 1] = rank;
            }
        } else {
            phase += PHASE[t];
            if (t === R || t === Q) majors++; else minors++;
            let cnt = 0, zh = 0, thr = 0;
            const ekx = white ? bkx : wkx, eky = white ? bky : wky;
            const epn = white ? (P | 8) : P, o1 = white ? 15 : -15, o2 = white ? 17 : -17;
            if (board[sq + o1] === epn || board[sq + o2] === epn) { vm -= 45; ve -= 30; }
            const myv = VAL_MG[t];
            if (t === N) {
                for (let i = 0; i < 8; i++) {
                    const s = sq + KNIGHT_D[i];
                    if (s & 0x88) continue;
                    const q = board[s];
                    if (!q || ((q ^ p) & 8)) {
                        if (board[s + o1] !== epn && board[s + o2] !== epn) cnt++;
                        const dx = (s & 7) - ekx, dy = (s >> 4) - eky;
                        if (dx >= -1 && dx <= 1 && dy >= -1 && dy <= 1) zh++;
                        if (q && (q & 7) !== K && VAL_MG[q & 7] > myv) thr++;
                    }
                }
                vm += (cnt - 4) * 4; ve += (cnt - 4) * 4;
            } else {
                const dirs = t === B ? BISHOP_D : t === R ? ROOK_D : KING_D;
                const dc = t === Q ? 8 : 4;
                for (let i = 0; i < dc; i++) {
                    const d = dirs[i];
                    let s = sq + d;
                    while (!(s & 0x88)) {
                        const q = board[s];
                        if (!q || ((q ^ p) & 8)) {
                            if (board[s + o1] !== epn && board[s + o2] !== epn) cnt++;
                            const dx = (s & 7) - ekx, dy = (s >> 4) - eky;
                            if (dx >= -1 && dx <= 1 && dy >= -1 && dy <= 1) zh++;
                            if (q && (q & 7) !== K && VAL_MG[q & 7] > myv) thr++;
                        }
                        if (q) break;
                        s += d;
                    }
                }
                if (t === B) { vm += (cnt - 5) * 4; ve += (cnt - 5) * 5; }
                else if (t === R) { vm += (cnt - 6) * 2; ve += (cnt - 6) * 4; }
                else { vm += cnt - 11; ve += (cnt - 11) * 2; }
            }
            if (thr) { vm += 28 * thr; ve += 22 * thr; }
            if (zh) {
                if (white) { wAtt++; wUnits += zh * ATK_W[t]; }
                else { bAtt++; bUnits += zh * ATK_W[t]; }
            }
            if (t === B) { if (white) wb++; else bb++; }
            else if (t === R) { if (white) rookSqs[0][nwr++] = sq; else rookSqs[1][nbr++] = sq; }
        }
        if (white) { mg += vm; eg += ve; } else { mg -= vm; eg -= ve; }
    }

    if (!pawns && !majors && minors <= 1) return 0;

    for (let i = 0; i < nwp; i++) {
        const sq = pawnSqs[0][i];
        const f = sq & 7, r = sq >> 4, fi = f + 1;
        if (wPF[fi] > 1) { mg -= 6; eg -= 12; }
        if (!wPF[fi - 1] && !wPF[fi + 1]) { mg -= 12; eg -= 16; }
        else if (board[sq - 15] === P || board[sq - 17] === P) { mg += 6; eg += 6; }
        if (bMax[fi - 1] <= r && bMax[fi] <= r && bMax[fi + 1] <= r) {
            let bm = PASS_MG[r], be = PASS_EG[r];
            if (board[sq + 16]) { bm >>= 1; be >>= 1; }
            if (r >= 3) be += (5 * dist(bk, sq + 16) - 2 * dist(wk, sq + 16)) * (r - 2);
            mg += bm; eg += be;
        }
    }
    for (let i = 0; i < nbp; i++) {
        const sq = pawnSqs[1][i];
        const f = sq & 7, r = sq >> 4, fi = f + 1, rr = 7 - r;
        if (bPF[fi] > 1) { mg += 6; eg += 12; }
        if (!bPF[fi - 1] && !bPF[fi + 1]) { mg += 12; eg += 16; }
        else if (board[sq + 15] === (P | 8) || board[sq + 17] === (P | 8)) { mg -= 6; eg -= 6; }
        if (wMin[fi - 1] >= r && wMin[fi] >= r && wMin[fi + 1] >= r) {
            let bm = PASS_MG[rr], be = PASS_EG[rr];
            if (board[sq - 16]) { bm >>= 1; be >>= 1; }
            if (rr >= 3) be += (5 * dist(wk, sq - 16) - 2 * dist(bk, sq - 16)) * (rr - 2);
            mg -= bm; eg -= be;
        }
    }
    for (let i = 0; i < nwr; i++) {
        const sq = rookSqs[0][i], fi = (sq & 7) + 1;
        if (!wPF[fi]) { if (!bPF[fi]) { mg += 22; eg += 10; } else { mg += 10; eg += 6; } }
        if ((sq >> 4) === 6) { mg += 10; eg += 20; }
    }
    for (let i = 0; i < nbr; i++) {
        const sq = rookSqs[1][i], fi = (sq & 7) + 1;
        if (!bPF[fi]) { if (!wPF[fi]) { mg -= 22; eg -= 10; } else { mg -= 10; eg -= 6; } }
        if ((sq >> 4) === 1) { mg -= 10; eg -= 20; }
    }
    if (wb >= 2) { mg += 30; eg += 45; }
    if (bb >= 2) { mg -= 30; eg -= 45; }

    mg += shieldScore(wk, true) - shieldScore(bk, false);
    if (wAtt >= 2) mg += Math.min(250, (wUnits * wUnits) >> 2);
    if (bAtt >= 2) mg -= Math.min(250, (bUnits * bUnits) >> 2);

    if (phase > 24) phase = 24;
    const sc = ((mg * phase + eg * (24 - phase)) / 24) | 0;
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

const TT_BITS = 21;
const TT_MASK = (1 << TT_BITS) - 1;
const ttLo = new Int32Array(1 << TT_BITS);
const ttHi = new Int32Array(1 << TT_BITS);
const ttMv = new Int32Array(1 << TT_BITS);
const ttSc = new Int16Array(1 << TT_BITS);
const ttDp = new Int8Array(1 << TT_BITS);
const ttFl = new Int8Array(1 << TT_BITS);

const lists = [];
const scores = [];
const quietLists = [];
for (let i = 0; i < MAXPLY + 4; i++) {
    lists.push(new Int32Array(256));
    scores.push(new Int32Array(256));
    quietLists.push(new Int32Array(64));
}
const killers = new Int32Array((MAXPLY + 4) * 2);
const historyTbl = new Int32Array(2 * 128 * 128);
const counterMv = new Int32Array(128 * 128);
const contHist = new Int16Array(2048 * 2048);
function contKey(i) { return i >= 0 && stMove[i] ? ((stPc[i] << 7) | ((stMove[i] >> 7) & 127)) : -1; }
const evalStack = new Int32Array(MAXPLY + 4);

const LMR = new Int8Array(64 * 64);
for (let d = 1; d < 64; d++) {
    for (let m = 1; m < 64; m++) LMR[d * 64 + m] = Math.floor(0.8 + Math.log(d) * Math.log(m) / 2.0);
}

let nodes = 0;
let stopped = false;
let startTime = 0;
let timeLimit = 0;

function checkTime() {
    if (performance.now() - startTime >= timeLimit) stopped = true;
}

const seeGain = new Int32Array(40);
const seeSq = new Int16Array(40);
const seePc = new Int8Array(40);

function lva(to, c) {
    const cc = c << 3;
    let s;
    if (c === WHITE) {
        s = to - 15; if (!(s & 0x88) && board[s] === P) return s;
        s = to - 17; if (!(s & 0x88) && board[s] === P) return s;
    } else {
        s = to + 15; if (!(s & 0x88) && board[s] === (P | 8)) return s;
        s = to + 17; if (!(s & 0x88) && board[s] === (P | 8)) return s;
    }
    for (let i = 0; i < 8; i++) {
        s = to + KNIGHT_D[i];
        if (!(s & 0x88) && board[s] === (N | cc)) return s;
    }
    let q = -1;
    for (let i = 0; i < 4; i++) {
        const d = BISHOP_D[i];
        s = to + d;
        while (!(s & 0x88)) {
            const p = board[s];
            if (p) {
                if (p === (B | cc)) return s;
                if (p === (Q | cc)) q = s;
                break;
            }
            s += d;
        }
    }
    for (let i = 0; i < 4; i++) {
        const d = ROOK_D[i];
        s = to + d;
        while (!(s & 0x88)) {
            const p = board[s];
            if (p) {
                if (p === (R | cc)) return s;
                if (p === (Q | cc)) q = s;
                break;
            }
            s += d;
        }
    }
    if (q >= 0) return q;
    for (let i = 0; i < 8; i++) {
        s = to + KING_D[i];
        if (!(s & 0x88) && board[s] === (K | cc)) return s;
    }
    return -1;
}

function see(m) {
    const from = m & 127, to = (m >> 7) & 127;
    const pc = board[from];
    const origTo = board[to];
    const victim = (m & F_EP) ? P : (origTo & 7);
    let d = 0;
    seeGain[0] = SEEV[victim];
    let atk = SEEV[pc & 7];
    board[from] = 0;
    board[to] = pc;
    let c = ((pc & 8) >> 3) ^ 1;
    let n = 0;
    for (;;) {
        d++;
        seeGain[d] = atk - seeGain[d - 1];
        if (Math.max(-seeGain[d - 1], seeGain[d]) < 0) break;
        const a = lva(to, c);
        if (a < 0) break;
        seeSq[n] = a; seePc[n] = board[a]; n++;
        atk = SEEV[board[a] & 7];
        board[a] = 0;
        c ^= 1;
        if (d >= 30) break;
    }
    while (--d > 0) seeGain[d - 1] = -Math.max(-seeGain[d - 1], seeGain[d]);
    while (n--) board[seeSq[n]] = seePc[n];
    board[to] = origTo;
    board[from] = pc;
    return seeGain[0];
}

function scoreMoves(list, sc, n, ply, ttMove, capsOnly) {
    const k1 = killers[ply * 2], k2 = killers[ply * 2 + 1];
    let cm = 0;
    if (!capsOnly && sp > 0 && stMove[sp - 1]) cm = counterMv[stMove[sp - 1] & 16383];
    const c1 = capsOnly ? -1 : contKey(sp - 1), c2 = capsOnly ? -1 : contKey(sp - 2);
    for (let i = 0; i < n; i++) {
        const m = list[i];
        let s;
        if (m === ttMove) {
            s = 1000000;
        } else if (m & F_CAP) {
            const victim = (m & F_EP) ? P : (board[(m >> 7) & 127] & 7);
            const attacker = board[m & 127] & 7;
            const promo = (m >> 14) & 7;
            s = 100000 + victim * 10 - attacker + (promo ? 50 : 0);
            if (!promo && VALUE[victim] < VALUE[attacker] && see(m) < 0) s = -200000 + victim * 10 - attacker;
        } else if ((m >> 14) & 7) {
            s = 90000 + ((m >> 14) & 7);
        } else if (capsOnly) {
            s = 0;
        } else if (m === k1) {
            s = 80000;
        } else if (m === k2) {
            s = 79000;
        } else if (m === cm) {
            s = 78000;
        } else {
            const to = (m >> 7) & 127, key = (board[m & 127] << 7) | to;
            s = historyTbl[(side << 14) | ((m & 127) << 7) | to];
            if (c1 >= 0) s += contHist[(c1 << 11) | key];
            if (c2 >= 0) s += contHist[(c2 << 11) | key];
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

function histUpdate(col, m, bonus, pc, c1, c2) {
    const k = (col << 14) | ((m & 127) << 7) | ((m >> 7) & 127);
    const h = historyTbl[k];
    historyTbl[k] = h + bonus - ((h * Math.abs(bonus) / 16384) | 0);
    const key = (pc << 7) | ((m >> 7) & 127);
    if (c1 >= 0) { const j = (c1 << 11) | key, v = contHist[j]; contHist[j] = v + bonus - ((v * Math.abs(bonus) / 16384) | 0); }
    if (c2 >= 0) { const j = (c2 << 11) | key, v = contHist[j]; contHist[j] = v + bonus - ((v * Math.abs(bonus) / 16384) | 0); }
}

function ttStore(idx, best, ply, depth, flag, bestMove) {
    let s = best;
    if (s > MATE - 200) s += ply; else if (s < -MATE + 200) s -= ply;
    ttLo[idx] = hashLo;
    ttHi[idx] = hashHi;
    ttMv[idx] = bestMove;
    ttSc[idx] = s;
    ttDp[idx] = depth;
    ttFl[idx] = flag;
}

function qsearch(alpha, beta, ply) {
    if ((++nodes & 1023) === 0) checkTime();
    if (stopped) return 0;
    if (ply >= MAXPLY) return evaluate();

    const idx = hashLo & TT_MASK;
    const hit = ttLo[idx] === hashLo && ttHi[idx] === hashHi;
    let ttMove = 0;
    if (hit) {
        ttMove = ttMv[idx];
        let s = ttSc[idx];
        if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
        const f = ttFl[idx];
        if (f === 0 || (f === 1 && s >= beta) || (f === 2 && s <= alpha)) return s;
    }

    const inCheck = attacked(kingSq[side], side ^ 1);
    const origAlpha = alpha;
    let best;
    let stand = 0;
    if (inCheck) {
        best = -MATE + ply;
    } else {
        stand = evaluate();
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
        best = stand;
    }

    const list = lists[ply], sc = scores[ply];
    const n = gen(list, !inCheck);
    scoreMoves(list, sc, n, ply, ttMove, !inCheck);
    let bestMove = 0;

    for (let i = 0; i < n; i++) {
        pick(list, sc, i, n);
        const m = list[i];
        if (!inCheck) {
            if (sc[i] < 0) break;
            if (!((m >> 14) & 7)) {
                const victim = (m & F_EP) ? P : (board[(m >> 7) & 127] & 7);
                if (stand + VALUE[victim] + 200 < alpha) continue;
            }
        }
        const mover = side;
        make(m);
        if (attacked(kingSq[mover], mover ^ 1)) { unmake(); continue; }
        const score = -qsearch(-beta, -alpha, ply + 1);
        unmake();
        if (stopped) return 0;
        if (score > best) {
            best = score;
            bestMove = m;
            if (score > alpha) {
                alpha = score;
                if (score >= beta) break;
            }
        }
    }
    if (!hit || ttDp[idx] <= 0) {
        ttStore(idx, best, ply, 0, best >= beta ? 1 : best > origAlpha ? 0 : 2, bestMove || ttMove);
    }
    return best;
}

function search(depth, alpha, beta, ply, nullOk, excluded) {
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
    let ttMove = 0, ttScore = 0, ttDepth = -1, ttFlag = -1;
    if (ttLo[idx] === hashLo && ttHi[idx] === hashHi) {
        ttMove = ttMv[idx];
        ttScore = ttSc[idx];
        if (ttScore > MATE - 200) ttScore -= ply; else if (ttScore < -MATE + 200) ttScore += ply;
        ttDepth = ttDp[idx];
        ttFlag = ttFl[idx];
        if (!pv && !excluded && ttDepth >= depth) {
            const s = ttScore, f = ttFlag;
            if (f === 0 || (f === 1 && s >= beta) || (f === 2 && s <= alpha)) return s;
        }
    }

    let staticEval = 0;
    let improving = false;
    if (inCheck) {
        evalStack[ply] = -INF;
    } else {
        staticEval = evaluate();
        evalStack[ply] = staticEval;
        improving = ply >= 2 && evalStack[ply - 2] > -INF && staticEval > evalStack[ply - 2];
    }

    if (!pv && !inCheck && !excluded) {
        if (depth <= 3 && staticEval + 200 + 150 * depth <= alpha) {
            const q = qsearch(alpha, beta, ply);
            if (q <= alpha) return q;
        }
        const rfp = staticEval - 75 * depth + (improving ? 50 : 0);
        if (depth <= 8 && beta < MATE - 200 && rfp >= beta && hasPieces(side)) return rfp;

        if (nullOk && depth >= 3 && staticEval >= beta && hasPieces(side)) {
            makeNull();
            const r = 3 + (depth >> 2) + Math.min(2, ((staticEval - beta) / 200) | 0);
            const s = -search(depth - 1 - r, -beta, -beta + 1, ply + 1, false, 0);
            unmakeNull();
            if (stopped) return 0;
            if (s >= beta) return s >= MATE - 200 ? beta : s;
        }
    }

    if (!ttMove && depth >= 5) depth--;

    let singExt = 0;
    if (!excluded && depth >= 7 && ttMove && ttDepth >= depth - 3 && (ttFlag === 0 || ttFlag === 1) &&
        Math.abs(ttScore) < MATE - 200) {
        const sBeta = ttScore - 2 * depth;
        const s = search((depth - 1) >> 1, sBeta - 1, sBeta, ply, false, ttMove);
        if (stopped) return 0;
        if (s < sBeta) singExt = 1;
        else if (sBeta >= beta) return sBeta;
    }

    const list = lists[ply], sc = scores[ply], quiets = quietLists[ply];
    const n = gen(list, false);
    scoreMoves(list, sc, n, ply, ttMove, false);
    const c1 = contKey(sp - 1), c2 = contKey(sp - 2);
    const k1 = killers[ply * 2], k2 = killers[ply * 2 + 1];

    const origAlpha = alpha;
    let best = -INF;
    let bestMove = 0;
    let legal = 0;
    let nq = 0;

    for (let i = 0; i < n; i++) {
        pick(list, sc, i, n);
        const m = list[i];
        if (m === excluded) continue;
        const isCap = (m & F_CAP) !== 0;
        const quiet = !isCap && !((m >> 14) & 7);
        const pc = board[m & 127];

        if (!pv && !inCheck && best > -MATE + 200 && legal > 0) {
            if (quiet && m !== k1 && m !== k2) {
                if (depth <= 3 && sc[i] < -3000 * depth) continue;
                if (depth <= 6 && see(m) < -60 * depth) continue;
            }
            if (isCap && depth <= 6 && sc[i] < -100000 && see(m) < -110 * depth) continue;
        }

        const mover = side;
        make(m);
        if (attacked(kingSq[mover], mover ^ 1)) { unmake(); continue; }
        legal++;

        const givesCheck = attacked(kingSq[side], mover);

        if (!pv && !inCheck && best > -MATE + 200 && !givesCheck && quiet) {
            if (depth <= 3 && legal > (improving ? 8 : 4) + depth * depth) { unmake(); continue; }
            if (depth <= 4 && staticEval + 90 + 100 * depth <= alpha) { unmake(); continue; }
        }

        const nd = depth - 1 + (m === ttMove ? singExt : 0);
        let score;
        if (legal === 1) {
            score = -search(nd, -beta, -alpha, ply + 1, true, 0);
        } else {
            let red = 0;
            if (depth >= 3 && legal > (pv ? 3 : 1) && (quiet || sc[i] < -100000)) {
                red = LMR[Math.min(depth, 63) * 64 + Math.min(legal, 63)];
                if (pv) red--;
                if (!improving) red++;
                if (givesCheck) red--;
                if (m === k1 || m === k2) red--;
                if (quiet) {
                    const key = (pc << 7) | ((m >> 7) & 127);
                    let h = historyTbl[(mover << 14) | ((m & 127) << 7) | ((m >> 7) & 127)];
                    if (c1 >= 0) h += contHist[(c1 << 11) | key];
                    if (c2 >= 0) h += contHist[(c2 << 11) | key];
                    red -= Math.max(-2, Math.min(2, (h / 8192) | 0));
                }
                if (red < 0) red = 0;
                if (red > nd - 1) red = nd - 1;
            }
            score = -search(nd - red, -alpha - 1, -alpha, ply + 1, true, 0);
            if (score > alpha && red > 0) score = -search(nd, -alpha - 1, -alpha, ply + 1, true, 0);
            if (score > alpha && score < beta) score = -search(nd, -beta, -alpha, ply + 1, true, 0);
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
                        if (k1 !== m) {
                            killers[ply * 2 + 1] = k1;
                            killers[ply * 2] = m;
                        }
                        const bonus = Math.min(2000, depth * depth * 5);
                        histUpdate(mover, m, bonus, pc, c1, c2);
                        for (let q = 0; q < nq; q++) histUpdate(mover, quiets[q], -bonus, board[quiets[q] & 127], c1, c2);
                        if (sp > 0 && stMove[sp - 1]) counterMv[stMove[sp - 1] & 16383] = m;
                    }
                    break;
                }
            }
        }
        if (quiet && nq < 63) quiets[nq++] = m;
    }

    if (!legal) return excluded ? alpha : inCheck ? -MATE + ply : 0;

    if (!excluded) {
        const flag = best >= beta ? 1 : best > origAlpha ? 0 : 2;
        if (ttLo[idx] !== hashLo || ttHi[idx] !== hashHi || depth >= ttDp[idx] - 3 || flag === 0) {
            ttStore(idx, best, ply, depth, flag, bestMove);
        }
    }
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

const BOOK_LINES = [
    "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8",
    "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8",
    "e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5",
    "e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3 f8b4",
    "e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5",
    "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5",
    "e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6 c1g5 e7e6",
    "e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6 f1d3 g8f6 e1g1 d8c7",
    "e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7",
    "e2e4 e7e6 d2d4 d7d5 b1d2 g8f6 e4e5 f6d7 f1d3 c7c5 c2c3 b8c6",
    "e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6",
    "e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2 c6c5",
    "e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 f2f4 f8g7 g1f3 e8g8",
    "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6",
    "d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6",
    "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5",
    "d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5",
    "d2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7 e1g1 e8g8",
    "d2d4 d7d5 g1f3 g8f6 c2c4 e7e6 b1c3 f8e7 c1f4 e8g8",
    "d2d4 g8f6 g1f3 e7e6 c2c4 d7d5 b1c3 f8e7 c1g5 e8g8",
    "g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8",
    "g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 d2d4 e8g8",
    "c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5 f1g2 d5b6",
    "c2c4 g8f6 b1c3 e7e6 e2e4 d7d5 e4e5 d5d4 e5f6 d4c3",
    "c2c4 c7c5 g1f3 g8f6 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7",
    "d2d4 f7f5 g2g3 g8f6 f1g2 g7g6 g1f3 f8g7 e1g1 e8g8",
];
const book = new Map();

function bookKey() {
    return hashLo + "/" + hashHi;
}

function buildBook() {
    for (const line of BOOK_LINES) {
        setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
        for (const s of line.split(" ")) {
            const mv = legalMoves().find((x) => uci(x) === s);
            if (!mv) break;
            const k = bookKey();
            if (!book.has(k)) book.set(k, []);
            book.get(k).push(s);
            make(mv);
        }
    }
}

function bookMove(moves) {
    const cands = book.get(bookKey());
    if (!cands) return 0;
    const s = cands[Math.floor(Math.random() * cands.length)];
    return moves.find((x) => uci(x) === s) || 0;
}

let rsMove = 0;
let rsScore = 0;

function rootSearch(depth, alpha, beta, rootList) {
    let bs = -INF, bm = 0, a = alpha;
    for (let i = 0; i < rootList.length; i++) {
        const m = rootList[i];
        make(m);
        let score;
        if (i === 0) {
            score = -search(depth - 1, -beta, -a, 1, true, 0);
        } else {
            score = -search(depth - 1, -a - 1, -a, 1, true, 0);
            if (score > a && score < beta && !stopped) score = -search(depth - 1, -beta, -a, 1, true, 0);
        }
        unmake();
        if (stopped) break;
        if (score > bs) {
            bs = score;
            bm = m;
            if (score > a) {
                a = score;
                if (a >= beta) break;
            }
        }
    }
    rsMove = bm;
    rsScore = bs;
}

function think(movetime, maxDepth, skill) {
    const moves = legalMoves();
    if (!moves.length) return 0;
    if (moves.length === 1) return moves[0];

    if (skill >= 8) {
        const bm = bookMove(moves);
        if (bm) {
            out("info depth 1 score cp 10 nodes 1 time 0 pv " + uci(bm));
            return bm;
        }
    }

    startTime = performance.now();
    timeLimit = Math.max(20, movetime - 25);
    stopped = false;
    nodes = 0;
    killers.fill(0);
    counterMv.fill(0);
    for (let i = 0; i < historyTbl.length; i++) historyTbl[i] >>= 1;

    const depthCap = skill >= 20 ? maxDepth : Math.min(maxDepth, 1 + Math.floor(skill * 0.45));

    const ordList = Int32Array.from(moves);
    const ordSc = new Int32Array(ordList.length);
    scoreMoves(ordList, ordSc, ordList.length, 0, 0, false);
    const order = Array.from(ordList.keys()).sort((x, y) => ordSc[y] - ordSc[x]);
    const rootList = order.map((i) => ordList[i]);

    let best = rootList[0];
    let prevScore = 0;
    let lastScore = 0;

    for (let depth = 1; depth <= depthCap; depth++) {
        let alpha = -INF, beta = INF, delta = 24;
        if (depth >= 5 && Math.abs(prevScore) < 1500) {
            alpha = prevScore - delta;
            beta = prevScore + delta;
        }
        let iterBest = 0, iterScore = -INF;
        for (;;) {
            rootSearch(depth, alpha, beta, rootList);
            if (rsMove) iterBest = rsMove;
            iterScore = rsScore;
            if (stopped) break;
            if (rsScore <= alpha && alpha > -INF) {
                alpha = Math.max(-INF, alpha - delta * 2);
                delta *= 2;
                if (alpha < -1500) alpha = -INF;
                continue;
            }
            if (rsScore >= beta && beta < INF) {
                beta = Math.min(INF, beta + delta * 2);
                delta *= 2;
                if (beta > 1500) beta = INF;
                continue;
            }
            break;
        }

        if (iterBest) {
            best = iterBest;
            const at = rootList.indexOf(iterBest);
            if (at > 0) { rootList.splice(at, 1); rootList.unshift(iterBest); }
        }
        if (stopped) break;

        prevScore = iterScore;
        lastScore = iterScore;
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
            const s = -search(d, -INF, INF, 1, true, 0);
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
    counterMv.fill(0);
    contHist.fill(0);
    evLo.fill(0); evHi.fill(0);
    killers.fill(0);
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
buildBook();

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
    module.exports = { handle, perft, setFen, legalMoves, uci, setOut: (f) => { out = f; }, getState: () => ({ hashLo, hashHi, half, inCheck: attacked(kingSq[side], side ^ 1), side }), evaluate };
}
