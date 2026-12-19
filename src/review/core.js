export const CLASSES = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

export const MATERIAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function winPct(cp) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function scoreToWin(score) {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  return winPct(score.cp);
}

export function scoreText(score) {
  if (score.mate !== undefined)
    return score.mate === 0 ? "#" : (score.mate > 0 ? "M" : "-M") + Math.abs(score.mate);
  const v = score.cp / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}

export function moveAccuracy(loss) {
  const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

export function gameAccuracy(list) {
  if (!list.length) return null;
  const mean = list.reduce((s, x) => s + x, 0) / list.length;
  const harm = list.length / list.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
  return Math.max(0, Math.min(100, (mean + harm) / 2));
}

export function parseInfoLine(line, turn) {
  if (!line.startsWith("info") || !line.includes(" score ") || !line.includes(" pv ")) return null;
  if (/ (lowerbound|upperbound)/.test(line)) return null;
  const sign = turn === "w" ? 1 : -1;
  const depth = parseInt((line.match(/ depth (\d+)/) || [])[1], 10);
  const k = parseInt((line.match(/ multipv (\d+)/) || [0, 1])[1], 10);
  const cp = line.match(/ score cp (-?\d+)/);
  const mate = line.match(/ score mate (-?\d+)/);
  if (!depth || (!cp && !mate)) return null;
  const pv = line.split(" pv ")[1].trim().split(/\s+/);
  return {
    k,
    depth,
    score: cp ? { cp: sign * parseInt(cp[1], 10) } : { mate: sign * parseInt(mate[1], 10) },
    pv,
  };
}

export function collectLines(best, bestmove, turn) {
  const lines = Object.keys(best)
    .map(Number)
    .sort((a, b) => a - b)
    .map((k) => ({ score: best[k].score, pv: best[k].pv, depth: best[k].depth }));
  if (!lines.length && bestmove && bestmove !== "(none)")
    lines.push({ score: { cp: 0 }, pv: [bestmove], depth: 0 });
  return { lines };
}

export async function analyzeGame(opts) {
  const { Chess, startFen, moves, engine, movetime, onProgress, isCancelled } = opts;
  const g = startFen ? new Chess(startFen) : new Chess();
  const fens = [g.fen()];
  moves.forEach((m) => {
    g.move({ from: m.from, to: m.to, promotion: m.promotion });
    fens.push(g.fen());
  });
  const results = [];
  for (let i = 0; i < fens.length; i++) {
    if (isCancelled && isCancelled()) throw new Error("cancelled");
    const c = new Chess(fens[i]);
    if (c.game_over()) {
      const white = c.in_checkmate() ? (c.turn() === "w" ? 0 : 100) : 50;
      results.push({ lines: [{ score: { cp: 0 }, pv: [] }], terminalWhite: white });
    } else {
      results.push(await engine.search(fens[i], { movetime, multipv: 2 }));
    }
    if (onProgress) onProgress(i + 1, fens.length);
  }
  return { fens, results };
}

export function posWhiteWin(res) {
  return res.terminalWhite !== undefined ? res.terminalWhite : scoreToWin(res.lines[0].score);
}

export function posScore(res) {
  if (res.terminalWhite !== undefined) return res.terminalWhite === 50 ? { cp: 0 } : { mate: 0 };
  return res.lines[0].score;
}

export function material(chess, color) {
  let s = 0;
  chess.board().forEach((row) =>
    row.forEach((p) => {
      if (p) s += (p.color === color ? 1 : -1) * MATERIAL[p.type];
    })
  );
  return s;
}

export function pieceWealth(chess) {
  let s = 0;
  chess.board().forEach((row) =>
    row.forEach((p) => {
      if (p && p.type !== "p" && p.type !== "k") s += MATERIAL[p.type];
    })
  );
  return s;
}

export function isSacrifice(Chess, fenBefore, uci, pvAfter, color) {
  const g = new Chess(fenBefore);
  const before = material(g, color);
  if (!g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }))
    return false;
  const line = (pvAfter || []).slice(0, 6);
  if (!line.length || line[0].slice(2, 4) !== uci.slice(2, 4)) return false;
  const checks = [];
  for (let i = 0; i < line.length; i++) {
    const m = g.move({
      from: line[i].slice(0, 2),
      to: line[i].slice(2, 4),
      promotion: line[i][4] || undefined,
    });
    if (!m) break;
    if (i % 2 === 1) checks.push(material(g, color) - before);
  }
  return checks.length >= 1 && checks[0] <= -2 && checks[checks.length - 1] <= -2;
}

export function uciToSan(Chess, fen, uci) {
  if (!uci) return "";
  const g = new Chess(fen);
  const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
  return m ? m.san : "";
}

function flipTurn(fen, turn) {
  const parts = fen.split(" ");
  parts[1] = turn;
  parts[3] = "-";
  return parts.join(" ");
}

export function moveIdea(Chess, fenBefore, uci) {
  const g = new Chess(fenBefore);
  const mover = g.turn();
  const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
  if (!m) return "other";
  if (/#$/.test(m.san)) return "mate";
  if (m.promotion) return "promote";
  if (m.flags.includes("k") || m.flags.includes("q")) return "castle";
  if (m.captured) {
    const recapture = g.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
    if (MATERIAL[m.captured] === MATERIAL[m.piece] && recapture) return "trade";
    return {
      q: "captureQueen",
      r: "captureRook",
      n: "captureMinor",
      b: "captureMinor",
      p: "capturePawn",
    }[m.captured];
  }
  if (/\+$/.test(m.san)) return "check";
  if (m.piece !== "p" && m.piece !== "k") {
    const attackedBefore = new Chess(flipTurn(fenBefore, g.turn()))
      .moves({ verbose: true })
      .some((x) => x.to === m.from && x.captured);
    const attackedAfter = g.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
    if (attackedBefore && !attackedAfter) return "retreat";
  }
  const home = mover === "w" ? "1" : "8";
  if ((m.piece === "n" || m.piece === "b") && m.from[1] === home) {
    return m.piece === "n" ? "developKnight" : "developBishop";
  }
  if (m.piece === "p") return ["d4", "e4", "d5", "e5"].includes(m.to) ? "centerPawn" : "pawnMove";
  return (
    { k: "moveKing", q: "moveQueen", r: "moveRook", n: "moveKnight", b: "moveBishop" }[m.piece] ||
    "other"
  );
}

export function describeMove(Chess, fen, uci) {
  const g = new Chess(fen);
  const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
  if (!m) return null;
  return {
    piece: m.piece,
    to: m.to,
    captured: m.captured || "",
    captureSquare: m.flags.includes("e") ? m.to[0] + m.from[1] : m.to,
    castle: m.flags.includes("k") || m.flags.includes("q"),
    promotion: m.promotion || "",
  };
}

export function lostPiece(Chess, fenBefore, uci, pvAfter, color) {
  const g = new Chess(fenBefore);
  const before = material(g, color);
  if (!g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }))
    return "";
  let first = null;
  let delta = null;
  const line = (pvAfter || []).slice(0, 4);
  for (let i = 0; i < line.length; i++) {
    const m = g.move({
      from: line[i].slice(0, 2),
      to: line[i].slice(2, 4),
      promotion: line[i][4] || undefined,
    });
    if (!m) break;
    if (i === 0 && m.captured) first = m;
    if (i === 1) delta = material(g, color) - before;
  }
  if (!first) return "";
  if (delta === null) delta = -MATERIAL[first.captured];
  if (delta > -1) return "";
  const t = first.captured;
  if (t === "q") return "hangsQueen";
  if (t === "r") return "hangsRook";
  if (t === "n" || t === "b") return "hangsMinor";
  return "losesPawn";
}

const mateAgainst = (score, color) =>
  !!score && score.mate !== undefined && (color === "w" ? score.mate < 0 : score.mate > 0);
const mateFor = (score, color) =>
  !!score && score.mate !== undefined && (color === "w" ? score.mate > 0 : score.mate < 0);

export const bookKey = (fen) => fen.split(" ").slice(0, 3).join(" ");

export function buildReview(opts) {
  const { Chess, moves, analysis, playerColor, openings } = opts;
  const { fens, results } = analysis;
  const out = [];
  let inBook = true;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const c = m.color;
    const mover = (white) => (c === "w" ? white : 100 - white);
    const R0 = results[i];
    const R1 = results[i + 1];
    const uci = m.from + m.to + (m.promotion || "");

    const w0 = mover(posWhiteWin(R0));
    const bestLine = R0.lines[0];
    const bestUci = bestLine && bestLine.pv[0] ? bestLine.pv[0] : "";
    const isBest = bestUci === uci;
    const sameLine = R0.lines.findIndex((l) => l.pv[0] === uci);
    const wAfter =
      sameLine >= 0 ? mover(scoreToWin(R0.lines[sameLine].score)) : mover(posWhiteWin(R1));
    const loss = isBest ? 0 : Math.max(0, w0 - wAfter);
    const prevLoss = i > 0 ? out[i - 1].loss : 0;

    const recapture = !!m.captured && i > 0 && !!moves[i - 1].captured && moves[i - 1].to === m.to;
    const gAfter = new Chess(fens[i + 1]);
    const key = bookKey(fens[i + 1]);
    inBook = inBook && !!openings[key];
    const bookInfo = inBook ? openings[key].split("|") : null;

    let cls;
    if (inBook) cls = "book";
    else {
      if (loss < 0.5) cls = "best";
      else if (loss < 2) cls = "excellent";
      else if (loss < 5) cls = "good";
      else if (loss < 10) cls = "inaccuracy";
      else if (loss < 20) cls = "mistake";
      else cls = "blunder";

      if ((cls === "inaccuracy" || cls === "mistake") && prevLoss >= 10 && w0 >= 60 && loss >= 7)
        cls = "miss";

      if (cls === "best" || cls === "excellent") {
        const afterPv = R1.lines && R1.lines[0] ? R1.lines[0].pv : [];
        const sac =
          !recapture &&
          loss < 2 &&
          w0 < 90 &&
          wAfter >= 40 &&
          isSacrifice(Chess, fens[i], uci, afterPv, c);
        if (sac) cls = "brilliant";
        else if (cls === "best" && isBest && !recapture && R0.lines[1]) {
          const gap = w0 - mover(scoreToWin(R0.lines[1].score));
          if (gap >= 15 && w0 > 10 && w0 < 90) cls = "great";
        }
      }
    }

    const wealth = pieceWealth(gAfter);
    let problem = "";
    if (!inBook && !isBest && loss >= 5) {
      if (mateAgainst(R1.lines[0] && R1.lines[0].score, c)) problem = "allowsMate";
      else if (mateFor(bestLine && bestLine.score, c)) problem = "missedMate";
      else problem = lostPiece(Chess, fens[i], uci, R1.lines[0] ? R1.lines[0].pv : [], c);
    }
    out.push({
      ply: i + 1,
      color: c,
      san: m.san,
      from: m.from,
      to: m.to,
      uci,
      cls,
      loss,
      winBefore: w0,
      winAfter: wAfter,
      bestUci: isBest ? "" : bestUci,
      bestSan: isBest ? "" : uciToSan(Chess, fens[i], bestUci),
      idea: moveIdea(Chess, fens[i], uci),
      bestIdea: isBest || !bestUci ? "" : moveIdea(Chess, fens[i], bestUci),
      bestMove: isBest || !bestUci ? null : describeMove(Chess, fens[i], bestUci),
      problem,
      evalText: scoreText(posScore(R1)),
      book: inBook,
      opening: bookInfo ? { eco: bookInfo[0], name: bookInfo[1] } : null,
      check: /[+#]$/.test(m.san) && !/#$/.test(m.san),
      mate: /#$/.test(m.san),
      castle: m.flags.includes("k") || m.flags.includes("q"),
      promotion: !!m.promotion,
      wealth,
    });
  }

  for (let i = 0; i < out.length; i++) {
    out[i].lastBook = out[i].book && !(out[i + 1] && out[i + 1].book);
  }

  let firstBookEnd = out.findIndex((x) => !x.book);
  if (firstBookEnd < 0) firstBookEnd = out.length;
  const midStart = Math.max(firstBookEnd, 16);
  let seenMid = false;
  let seenEnd = false;
  out.forEach((x, i) => {
    x.phase = "opening";
    if (x.wealth <= 24) x.phase = "endgame";
    else if (i >= midStart) x.phase = "middlegame";
    if (x.phase === "middlegame" && !seenMid && !seenEnd) {
      x.phaseStart = "middlegame";
      seenMid = true;
    }
    if (x.phase === "endgame" && !seenEnd) {
      x.phaseStart = "endgame";
      seenEnd = true;
    }
  });

  const accList = { w: [], b: [] };
  const counts = { w: {}, b: {} };
  CLASSES.forEach((k) => {
    counts.w[k] = 0;
    counts.b[k] = 0;
  });
  out.forEach((x) => {
    accList[x.color].push(moveAccuracy(x.loss));
    counts[x.color][x.cls]++;
  });

  return {
    fens,
    moves: out,
    graph: results.map(posWhiteWin),
    graphText: results.map((r) => scoreText(posScore(r))),
    accuracy: { w: gameAccuracy(accList.w), b: gameAccuracy(accList.b) },
    counts,
    playerColor,
  };
}
