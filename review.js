(function (root) {
  "use strict";

  const CLASSES = ["brilliant", "great", "best", "excellent", "good", "book", "inaccuracy", "mistake", "miss", "blunder"];
  const MATERIAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  function winPct(cp) {
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  }

  function scoreToWin(score) {
    if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
    return winPct(score.cp);
  }

  function scoreText(score) {
    if (score.mate !== undefined) return score.mate === 0 ? "#" : (score.mate > 0 ? "M" : "-M") + Math.abs(score.mate);
    const v = score.cp / 100;
    return (v > 0 ? "+" : "") + v.toFixed(2);
  }

  function moveAccuracy(loss) {
    const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
    return Math.max(0, Math.min(100, a));
  }

  function gameAccuracy(list) {
    if (!list.length) return null;
    const mean = list.reduce((s, x) => s + x, 0) / list.length;
    const harm = list.length / list.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
    return Math.max(0, Math.min(100, (mean + harm) / 2));
  }

  function parseInfo(line, turn) {
    if (!line.startsWith("info") || !line.includes(" score ") || !line.includes(" pv ")) return null;
    if (/ (lowerbound|upperbound)/.test(line)) return null;
    const sign = turn === "w" ? 1 : -1;
    const depth = parseInt((line.match(/ depth (\d+)/) || [])[1], 10);
    const k = parseInt((line.match(/ multipv (\d+)/) || [0, 1])[1], 10);
    const cp = line.match(/ score cp (-?\d+)/);
    const mate = line.match(/ score mate (-?\d+)/);
    if (!depth || (!cp && !mate)) return null;
    const pv = line.split(" pv ")[1].trim().split(/\s+/);
    return { k, depth, score: cp ? { cp: sign * parseInt(cp[1], 10) } : { mate: sign * parseInt(mate[1], 10) }, pv };
  }

  function collectLines(best, bestmove, turn) {
    const lines = Object.keys(best)
      .map(Number)
      .sort((a, b) => a - b)
      .map((k) => ({ score: best[k].score, pv: best[k].pv, depth: best[k].depth }));
    if (!lines.length && bestmove && bestmove !== "(none)") lines.push({ score: { cp: 0 }, pv: [bestmove], depth: 0 });
    return { lines };
  }

  async function analyzeGame(opts) {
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

  function posWhiteWin(res) {
    return res.terminalWhite !== undefined ? res.terminalWhite : scoreToWin(res.lines[0].score);
  }
  function posScore(res) {
    if (res.terminalWhite !== undefined) return res.terminalWhite === 50 ? { cp: 0 } : { mate: 0 };
    return res.lines[0].score;
  }

  function material(chess, color) {
    let s = 0;
    chess.board().forEach((row) =>
      row.forEach((p) => {
        if (p) s += (p.color === color ? 1 : -1) * MATERIAL[p.type];
      })
    );
    return s;
  }

  function pieceWealth(chess) {
    let s = 0;
    chess.board().forEach((row) =>
      row.forEach((p) => {
        if (p && p.type !== "p" && p.type !== "k") s += MATERIAL[p.type];
      })
    );
    return s;
  }

  function isSacrifice(Chess, fenBefore, uci, pvAfter, color) {
    const g = new Chess(fenBefore);
    const before = material(g, color);
    if (!g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined })) return false;
    const line = (pvAfter || []).slice(0, 6);
    if (!line.length || line[0].slice(2, 4) !== uci.slice(2, 4)) return false;
    const checks = [];
    for (let i = 0; i < line.length; i++) {
      const m = g.move({ from: line[i].slice(0, 2), to: line[i].slice(2, 4), promotion: line[i][4] || undefined });
      if (!m) break;
      if (i % 2 === 1) checks.push(material(g, color) - before);
    }
    return checks.length >= 1 && checks[0] <= -2 && checks[checks.length - 1] <= -2;
  }

  function uciToSan(Chess, fen, uci) {
    if (!uci) return "";
    const g = new Chess(fen);
    const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    return m ? m.san : "";
  }

  const bookKey = (fen) => fen.split(" ").slice(0, 3).join(" ");

  function buildReview(opts) {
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
      const wAfter = sameLine >= 0 ? mover(scoreToWin(R0.lines[sameLine].score)) : mover(posWhiteWin(R1));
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

        if ((cls === "inaccuracy" || cls === "mistake") && prevLoss >= 10 && w0 >= 60 && loss >= 7) cls = "miss";

        if (cls === "best" || cls === "excellent") {
          const afterPv = R1.lines && R1.lines[0] ? R1.lines[0].pv : [];
          const sac = !recapture && loss < 2 && w0 < 90 && wAfter >= 40 && isSacrifice(Chess, fens[i], uci, afterPv, c);
          if (sac) cls = "brilliant";
          else if (cls === "best" && isBest && !recapture && R0.lines[1]) {
            const gap = w0 - mover(scoreToWin(R0.lines[1].score));
            if (gap >= 15 && w0 > 10 && w0 < 90) cls = "great";
          }
        }
      }

      const wealth = pieceWealth(gAfter);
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

  const core = { CLASSES, winPct, scoreToWin, scoreText, moveAccuracy, gameAccuracy, parseInfo, collectLines, analyzeGame, buildReview, uciToSan };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = core;
  }
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  const MOVETIME = 400;
  const TOP_ORDER = ["brilliant", "great", "best", "excellent", "good", "inaccuracy", "mistake", "miss", "blunder"];

  const META = {
    brilliant: { title: "a brilliant move", name: "Brilliant", color: "#1baca6", glyph: "!!" },
    great: { title: "a great move", name: "Great", color: "#5c8bb0", glyph: "!" },
    best: { title: "the best move", name: "Best", color: "#81b64c", glyph: "star" },
    excellent: { title: "an excellent move", name: "Excellent", color: "#96bc4b", glyph: "thumb" },
    good: { title: "a good move", name: "Good", color: "#8aa98a", glyph: "check" },
    book: { title: "a book move", name: "Book", color: "#a88865", glyph: "book" },
    inaccuracy: { title: "an inaccuracy", name: "Inaccuracy", color: "#e8b83f", glyph: "?!" },
    mistake: { title: "a mistake", name: "Mistake", color: "#e6912c", glyph: "?" },
    miss: { title: "a miss", name: "Miss", color: "#e0605e", glyph: "x" },
    blunder: { title: "a blunder", name: "Blunder", color: "#ca3431", glyph: "??" },
  };

  const GLYPHS = {
    star: '<path transform="translate(4.2 4)" d="M6 .6l1.7 3.6 3.9.5-2.9 2.7.8 3.9L6 9.3 2.5 11.3l.8-3.9L.4 4.7l3.9-.5z" fill="#fff"/>',
    thumb:
      '<path transform="translate(3.6 3.4) scale(.55)" d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" fill="#fff"/>',
    check: '<path d="M5.6 10.4l3 3 5.8-6.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    x: '<path d="M6.6 6.6l6.8 6.8M13.4 6.6l-6.8 6.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
    book: '<path d="M4.8 6h4.6v8.2H4.8zM10.6 6h4.6v8.2h-4.6z" fill="#fff"/>',
  };

  function iconHTML(cls) {
    const m = META[cls];
    const g = GLYPHS[m.glyph] || '<text x="10" y="14.2" text-anchor="middle" font-size="11.5" font-weight="800" font-family="Public Sans, system-ui, sans-serif" fill="#fff">' + m.glyph + "</text>";
    return '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="' + m.color + '"/>' + g + "</svg>";
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function icon(cls) {
    const s = el("span", "rv-ic");
    s.innerHTML = iconHTML(cls);
    s.title = META[cls].name;
    return s;
  }

  const recent = {};
  function pick(group, sub) {
    const groupObj = COACH_LINES[group] || {};
    const arr = groupObj[sub] || groupObj.any || [];
    if (!arr.length) return { text: "", src: "" };
    const useSub = groupObj[sub] ? sub : "any";
    const k = group + "." + useSub;
    const used = recent[k] || (recent[k] = []);
    let free = arr.map((_, i) => i).filter((i) => !used.includes(i));
    if (!free.length) {
      used.length = 0;
      free = arr.map((_, i) => i);
    }
    const i = free[Math.floor(Math.random() * free.length)];
    used.push(i);
    return { text: arr[i], src: COACH.audioFolder + group + "/" + useSub + "-" + (i + 1) + "." + COACH.audioExt };
  }

  let audioEl = null;
  let speakToken = 0;

  function voiceEnabled() {
    const t = $("coachVoiceToggle");
    return !t || t.checked;
  }

  function stopVoice() {
    speakToken++;
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {}
      audioEl = null;
    }
    try {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch {}
  }

  function speakTTS(text, token, next) {
    if (!COACH.browserTTS || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      next();
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.rate = COACH.ttsRate || 1;
    u.pitch = COACH.ttsPitch || 1;
    if (COACH.ttsVoice) {
      const v = window.speechSynthesis.getVoices().find((x) => x.name.indexOf(COACH.ttsVoice) >= 0);
      if (v) u.voice = v;
    }
    u.onend = next;
    u.onerror = next;
    window.speechSynthesis.speak(u);
  }

  function playOne(item, token, next) {
    let handled = false;
    const fallback = () => {
      if (handled) return;
      handled = true;
      if (token === speakToken) speakTTS(item.text, token, next);
    };
    if (!item.src) {
      fallback();
      return;
    }
    const a = new Audio(item.src);
    audioEl = a;
    a.onended = () => {
      handled = true;
      next();
    };
    a.onerror = fallback;
    const p = a.play();
    if (p && p.catch)
      p.catch((e) => {
        if (e && e.name === "NotAllowedError") handled = true;
        else fallback();
      });
  }

  function speak(items) {
    stopVoice();
    if (!voiceEnabled()) return;
    const token = speakToken;
    const queue = items.filter((x) => x && x.text);
    const next = () => {
      if (token !== speakToken || !queue.length) return;
      playOne(queue.shift(), token, next);
    };
    next();
  }

  const DEFAULT_AVATAR =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#3a3733"/><circle cx="50" cy="42" r="20" fill="#edd6b0"/><circle cx="43" cy="40" r="3" fill="#1b1410"/><circle cx="57" cy="40" r="3" fill="#1b1410"/><path d="M42 50q8 7 16 0" fill="none" stroke="#1b1410" stroke-width="3" stroke-linecap="round"/><path d="M22 92q4-24 28-24t28 24z" fill="#9cc25b"/></svg>'
    );

  function avatar(cls) {
    const img = el("img", cls);
    img.alt = "";
    img.src = COACH.avatar;
    img.onerror = () => {
      img.onerror = null;
      img.src = DEFAULT_AVATAR;
    };
    return img;
  }

  const A = { status: "idle", key: "", data: null, done: 0, total: 0, worker: null, token: 0, summary: null, spoken: false };

  function eligible() {
    return (
      typeof game !== "undefined" &&
      !$("gameScreen").hidden &&
      !freeMode &&
      mode === "pve" &&
      game.game_over() &&
      game.history().length >= 2
    );
  }

  function gameKey() {
    const moves = game.history({ verbose: true });
    const startFen = (game.header() || {}).FEN || "";
    return startFen + "|" + moves.map((m) => m.from + m.to + (m.promotion || "")).join(",");
  }

  function killWorker() {
    if (A.worker) {
      try {
        A.worker.terminate();
      } catch {}
      A.worker = null;
    }
  }

  function createEngine() {
    return new Promise((resolve, reject) => {
      let w;
      try {
        w = new Worker(ENGINES.stockfish.path);
      } catch (e) {
        reject(e);
        return;
      }
      A.worker = w;
      let handler = null;
      const send = (c) => w.postMessage(c);
      w.onmessage = (ev) => handler && handler(String(ev.data));
      w.onerror = () => {
        reject(new Error("engine failed"));
        if (handler) handler("__error__");
      };
      const cores = navigator.hardwareConcurrency || 2;
      const threads = window.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
      handler = (line) => {
        if (line === "uciok") {
          send("setoption name Threads value " + threads);
          send("setoption name Hash value 64");
          send("setoption name MultiPV value 2");
          send("isready");
        } else if (line === "readyok") {
          handler = null;
          resolve({
            search(fen, o) {
              return new Promise((res, rej) => {
                const turn = fen.split(" ")[1];
                const best = {};
                handler = (l) => {
                  if (l === "__error__") return rej(new Error("engine failed"));
                  if (l.startsWith("bestmove")) {
                    handler = null;
                    res(collectLines(best, l.split(" ")[1], turn));
                    return;
                  }
                  const info = parseInfo(l, turn);
                  if (info && (!best[info.k] || info.depth >= best[info.k].depth)) best[info.k] = info;
                };
                send("position fen " + fen);
                send("go movetime " + o.movetime);
              });
            },
          });
        }
      };
      send("uci");
    });
  }

  function notify() {
    refreshOver();
    if (S.active) onAnalysisUpdate();
  }

  function startAnalysis() {
    const key = gameKey();
    if (A.key === key && (A.status === "running" || A.status === "done")) return;
    cancelAnalysis(false);
    const token = ++A.token;
    A.key = key;
    A.status = "running";
    A.data = null;
    A.done = 0;
    A.total = 0;
    A.summary = null;
    A.spoken = false;
    const moves = game.history({ verbose: true });
    const startFen = (game.header() || {}).FEN || null;
    const color = playerColor;
    (async () => {
      try {
        const engine = await createEngine();
        if (token !== A.token) return;
        const analysis = await analyzeGame({
          Chess,
          startFen,
          moves,
          engine,
          movetime: MOVETIME,
          onProgress: (d, t) => {
            if (token !== A.token) return;
            A.done = d;
            A.total = t;
            notify();
          },
          isCancelled: () => token !== A.token,
        });
        if (token !== A.token) return;
        A.data = buildReview({ Chess, moves, analysis, playerColor: color, openings: OPENINGS });
        A.status = "done";
      } catch (e) {
        if (token !== A.token) return;
        A.status = "failed";
      }
      killWorker();
      notify();
    })();
    notify();
  }

  function cancelAnalysis(tell) {
    A.token++;
    killWorker();
    A.status = "idle";
    A.key = "";
    A.data = null;
    A.summary = null;
    A.spoken = false;
    if (tell) notify();
  }

  function summaryLines(data) {
    const acc = data.accuracy[data.playerColor] || 0;
    const bucket = acc >= 90 ? "elite" : acc >= 80 ? "great" : acc >= 70 ? "good" : acc >= 60 ? "okay" : acc >= 45 ? "rough" : "tough";
    let res = "draw";
    if (game.in_checkmate()) res = game.turn() === data.playerColor ? "loss" : "win";
    return [pick("summary", bucket), pick("result", res)];
  }

  let overBlock = null;
  const OB = {};

  function buildOverBlock() {
    const body = document.querySelector("#overDialog .over-body");
    const actions = body && body.querySelector(".over-actions");
    if (!actions) return;
    overBlock = el("div", "rv-over");
    overBlock.hidden = true;
    const coach = el("div", "rv-over-coach");
    OB.bubble = el("div", "rv-bubble");
    OB.bubble.setAttribute("aria-live", "polite");
    coach.append(avatar("rv-avatar"), OB.bubble);
    OB.prog = el("div", "rv-progress thin");
    OB.fill = el("span");
    OB.prog.appendChild(OB.fill);
    OB.stats = el("div", "rv-over-stats");
    overBlock.append(coach, OB.prog, OB.stats);
    actions.before(overBlock);

    OB.voice = el("button", "icon-btn rv-over-voice");
    OB.voice.type = "button";
    OB.voice.onclick = toggleVoice;
    body.appendChild(OB.voice);
    updateVoiceButtons();
  }

  function refreshOver() {
    if (!overBlock) return;
    const auto = $("autoReviewToggle") ? $("autoReviewToggle").checked : true;
    const show = eligible() && auto && (A.status === "running" || A.status === "done");
    overBlock.hidden = !show;
    OB.voice.hidden = !show;
    document.querySelector("#overDialog .over-actions").classList.toggle("has-review", eligible());
    if (!show) return;

    if (A.status === "running") {
      if (!OB.waiting) {
        OB.waiting = pick("analyzing", "any");
        OB.bubble.textContent = OB.waiting.text;
      }
      OB.prog.hidden = false;
      OB.fill.style.width = (A.total ? Math.round((A.done / A.total) * 100) : 0) + "%";
      OB.stats.hidden = true;
      return;
    }

    OB.waiting = null;
    OB.prog.hidden = true;
    if (!A.summary) A.summary = summaryLines(A.data);
    OB.bubble.textContent = A.summary.map((l) => l.text).join(" ");
    OB.stats.innerHTML = "";
    const counts = A.data.counts[A.data.playerColor];
    const top = TOP_ORDER.filter((k) => counts[k] > 0).slice(0, 3);
    top.forEach((k) => {
      const tile = el("div", "rv-stat");
      const row = el("div", "rv-stat-row");
      row.append(icon(k), el("b", "", String(counts[k])));
      const name = el("span", "rv-stat-name", META[k].name);
      name.style.color = META[k].color;
      tile.append(row, name);
      OB.stats.appendChild(tile);
    });
    OB.stats.hidden = !top.length;
    if (!A.spoken && $("overDialog").open && !S.active) {
      A.spoken = true;
      speak(A.summary);
    }
  }

  const S = {
    active: false,
    phase: "idle",
    data: null,
    ply: 0,
    showBest: false,
    atEnd: false,
    lineCache: {},
    playing: null,
    desk: null,
    oldDesk: null,
    refs: {},
    analyzeTimer: null,
  };

  function drawBoard() {
    const o = orientation();
    const d = S.data;
    const fen = d ? d.fens[S.ply] : game.fen();
    const g = new Chess(fen);
    const grid = g.board();
    const mv = d && S.ply > 0 ? d.moves[S.ply - 1] : null;
    const inCheck = g.in_check() ? findKingOf(grid, g.turn()) : null;
    boardEl.innerHTML = "";
    boardEl.classList.add("rv");

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const r = o === "w" ? row : 7 - row;
        const f = o === "w" ? col : 7 - col;
        const name = FILES[f] + (8 - r);
        const piece = grid[r][f];
        const sq = document.createElement("div");
        sq.className = "sq " + ((r + f) % 2 === 0 ? "light" : "dark");
        sq.dataset.sq = name;
        sq.setAttribute("aria-label", name + (piece ? ", " + (piece.color === "w" ? "white " : "black ") + NAMES[piece.type] : ", empty"));
        if (mv && (name === mv.from || name === mv.to)) sq.classList.add("last");
        if (name === inCheck) sq.classList.add("check");
        if (col === 0) sq.appendChild(coord("rank", String(8 - r)));
        if (row === 7) sq.appendChild(coord("file", FILES[f]));
        if (piece) {
          const p = document.createElement("span");
          p.className = "piece";
          p.appendChild(pieceImg(piece.color, piece.type));
          sq.appendChild(p);
        }
        if (mv && S.phase === "moves" && name === mv.to) {
          const badge = el("span", "rv-badge");
          badge.innerHTML = iconHTML(mv.cls);
          sq.appendChild(badge);
        }
        boardEl.appendChild(sq);
      }
    }

    if (S.showBest && mv && mv.bestUci) drawArrow(mv.bestUci);

    $("evalBar").classList.toggle("flipped", o === "b");
    setEvalBar(d ? d.graph[S.ply] : 50);
  }

  function findKingOf(grid, color) {
    for (let r = 0; r < 8; r++)
      for (let f = 0; f < 8; f++) {
        const p = grid[r][f];
        if (p && p.type === "k" && p.color === color) return FILES[f] + (8 - r);
      }
    return null;
  }

  function drawArrow(uci) {
    const a = dispXY(uci.slice(0, 2));
    const b = dispXY(uci.slice(2, 4));
    const x1 = a.col + 0.5;
    const y1 = a.row + 0.5;
    const x2 = b.col + 0.5;
    const y2 = b.row + 0.5;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const head = 0.42;
    const sx = x2 - ux * head;
    const sy = y2 - uy * head;
    const nx = -uy * 0.24;
    const ny = ux * 0.24;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "rv-arrows");
    svg.setAttribute("viewBox", "0 0 8 8");
    svg.innerHTML =
      '<line x1="' + (x1 + ux * 0.18) + '" y1="' + (y1 + uy * 0.18) + '" x2="' + sx + '" y2="' + sy + '" stroke="#81b64c" stroke-opacity=".85" stroke-width=".2" stroke-linecap="round"/>' +
      '<polygon points="' + x2 + "," + y2 + " " + (sx + nx) + "," + (sy + ny) + " " + (sx - nx) + "," + (sy - ny) + '" fill="#81b64c" fill-opacity=".85"/>';
    boardEl.appendChild(svg);
  }

  function lineFor(ply) {
    if (S.lineCache[ply]) return S.lineCache[ply];
    const d = S.data;
    const m = d.moves[ply - 1];
    const mine = m.color === d.playerColor;
    const side = mine ? "me" : "them";
    const chance = (p) => Math.random() < p;
    let line;

    if (m.mate) line = pick("event", mine ? "mateMe" : "mateThem");
    else if (m.book) line = m.lastBook ? pick("lastBook", "any") : pick("book", "any");
    else {
      const winMe = (x) => (d.playerColor === "w" ? x : 100 - x);
      const before = winMe(d.graph[ply - 1]);
      const after = winMe(d.graph[ply]);
      const bad = m.cls === "mistake" || m.cls === "blunder" || m.cls === "miss";
      if (mine && bad && before >= 70 && after < 45 && chance(0.5)) line = pick("swing", "threwAway");
      else if (mine && !bad && before <= 30 && after >= 48 && chance(0.7)) line = pick("swing", "comeback");
      else if (!mine && bad && 100 - before >= 70 && 100 - after < 45 && chance(0.5)) line = pick("swing", "theyThrewAway");
      else if (!mine && !bad && 100 - before <= 30 && 100 - after >= 48 && chance(0.6)) line = pick("swing", "theyComeback");
      else if (m.phaseStart && !bad && chance(0.6)) line = pick("phase", m.phaseStart);
      else if (m.promotion && chance(0.8)) line = pick("event", mine ? "promote" : "promoteThem");
      else if (m.castle && !bad && chance(0.6)) line = pick("event", mine ? "castle" : "castleThem");
      else if (m.check && ["best", "excellent", "good"].includes(m.cls) && chance(0.35)) line = pick("event", mine ? "check" : "checkThem");
      else line = pick(m.cls, side);
    }
    S.lineCache[ply] = line;
    return line;
  }

  function buildDesk() {
    const desk = el("aside", "desk review");
    desk.id = "reviewDesk";
    desk.setAttribute("aria-label", "Game review");

    const head = el("div", "desk-head");
    const back = el("button", "icon-btn");
    back.type = "button";
    back.setAttribute("aria-label", "Close review");
    back.title = "Close review";
    back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-x"/></svg>';
    back.onclick = close;
    const title = el("h2", "desk-title", "Game Review");
    const vbtn = el("button", "icon-btn rv-voice");
    vbtn.type = "button";
    vbtn.onclick = toggleVoice;
    head.append(back, title, vbtn);

    const body = el("div", "rv-body");
    const coach = el("div", "rv-coach");
    const bubble = el("div", "rv-bubble");
    bubble.setAttribute("aria-live", "polite");
    coach.append(avatar("rv-avatar"), bubble);

    const content = el("div", "rv-content");
    const foot = el("div", "rv-foot");
    body.append(coach, content);
    desk.append(head, body, foot);

    S.refs = { desk, bubble, content, foot, vbtn, body };
    updateVoiceButtons();
    return desk;
  }

  const SPEAKER_ON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" fill="currentColor"/></svg>';
  const SPEAKER_OFF =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.6 3l2.4-2.4-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4z" fill="currentColor"/></svg>';

  function updateVoiceButtons() {
    const on = voiceEnabled();
    [S.refs.vbtn, OB.voice].forEach((b) => {
      if (!b) return;
      b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Coach voice on" : "Coach voice off";
      b.setAttribute("aria-label", b.title);
      b.innerHTML = on ? SPEAKER_ON : SPEAKER_OFF;
    });
  }

  function toggleVoice() {
    const t = $("coachVoiceToggle");
    if (!t) return;
    t.checked = !t.checked;
    t.dispatchEvent(new Event("change"));
  }

  function say(lines, extra) {
    const list = Array.isArray(lines) ? lines : [lines];
    const b = S.refs.bubble;
    b.innerHTML = "";
    if (extra) b.appendChild(extra);
    b.appendChild(el("p", "rv-say", list.map((l) => l.text).join(" ")));
    speak(list);
  }

  function graphEl(interactive) {
    const d = S.data;
    const W = 600;
    const H = 110;
    const n = d.graph.length - 1;
    const x = (i) => (n ? (i / n) * W : 0);
    const y = (w) => H - (w / 100) * H;
    let path = "M0," + H;
    d.graph.forEach((w, i) => (path += " L" + x(i).toFixed(1) + "," + y(w).toFixed(1)));
    path += " L" + W + "," + H + " Z";
    let dots = "";
    d.moves.forEach((m) => {
      if (["brilliant", "great", "mistake", "miss", "blunder"].includes(m.cls)) {
        dots += '<circle cx="' + x(m.ply).toFixed(1) + '" cy="' + y(d.graph[m.ply]).toFixed(1) + '" r="4.2" fill="' + META[m.cls].color + '" stroke="#262421" stroke-width="1.5"/>';
      }
    });
    const wrap = el("div", "rv-graph");
    wrap.innerHTML =
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Evaluation graph"><rect width="' + W + '" height="' + H + '" fill="#403d39"/>' +
      '<path d="' + path + '" fill="#f1eee6"/>' +
      '<line x1="0" x2="' + W + '" y1="' + H / 2 + '" y2="' + H / 2 + '" stroke="#8a8782" stroke-opacity=".6" stroke-width="1"/>' +
      dots +
      '<line class="rv-cursor" x1="0" x2="0" y1="0" y2="' + H + '" stroke="#e8a33d" stroke-width="2"/></svg>';
    if (interactive) {
      wrap.classList.add("click");
      wrap.addEventListener("click", (e) => {
        const r = wrap.getBoundingClientRect();
        const i = Math.round(((e.clientX - r.left) / r.width) * n);
        if (S.phase === "moves") go(Math.max(0, Math.min(n, i)));
      });
    }
    return wrap;
  }

  function moveCursor() {
    const c = S.refs.content.querySelector(".rv-cursor");
    if (!c || !S.data) return;
    const n = S.data.graph.length - 1;
    const x = n ? (S.ply / n) * 600 : 0;
    c.setAttribute("x1", x);
    c.setAttribute("x2", x);
  }

  function showAnalyzing() {
    S.phase = "analyzing";
    const c = S.refs.content;
    c.innerHTML = "";
    S.refs.foot.innerHTML = "";
    const bar = el("div", "rv-progress");
    const fill = el("span");
    bar.appendChild(fill);
    const txt = el("p", "rv-ptext", "Starting the engine…");
    c.append(bar, txt);
    S.refs.fill = fill;
    S.refs.ptext = txt;
    say(pick("analyzing", "any"));
    clearInterval(S.analyzeTimer);
    S.analyzeTimer = setInterval(() => {
      if (S.phase === "analyzing") say(pick("analyzing", "any"));
    }, 6500);
    progress();
  }

  function progress() {
    if (!S.refs.fill || !A.total) return;
    S.refs.fill.style.width = Math.round((A.done / A.total) * 100) + "%";
    S.refs.ptext.textContent = "Checking position " + A.done + " of " + A.total;
  }

  function onAnalysisUpdate() {
    if (S.phase !== "analyzing") return;
    if (A.status === "running") progress();
    else if (A.status === "done") {
      S.data = A.data;
      S.lineCache = {};
      showSummary();
    } else if (A.status === "failed") showFailed();
  }

  function showFailed() {
    clearInterval(S.analyzeTimer);
    S.phase = "failed";
    S.refs.content.innerHTML = "";
    const retry = el("button", "btn primary wide", "Try again");
    retry.type = "button";
    retry.onclick = () => {
      showAnalyzing();
      startAnalysis();
    };
    S.refs.content.appendChild(retry);
    say(pick("analyzeFail", "any"));
  }

  function showSummary() {
    clearInterval(S.analyzeTimer);
    S.phase = "summary";
    S.ply = 0;
    const d = S.data;
    const c = S.refs.content;
    c.innerHTML = "";
    S.refs.foot.innerHTML = "";

    c.appendChild(graphEl(false));

    const you = d.playerColor;
    const opp = you === "w" ? "b" : "w";
    const table = el("div", "rv-table");
    const head = el("div", "rv-row rv-headrow");
    head.append(el("span", ""), who("You", you), who(engineName(), opp));
    table.appendChild(head);
    const acc = el("div", "rv-row rv-acc");
    acc.append(el("span", "rv-label", "Accuracy"), accBox(d.accuracy[you]), accBox(d.accuracy[opp]));
    table.appendChild(acc);
    CLASSES.forEach((k) => {
      const row = el("div", "rv-row");
      if (!d.counts[you][k] && !d.counts[opp][k]) row.classList.add("zero");
      const label = el("span", "rv-label");
      label.append(icon(k), document.createTextNode(" " + META[k].name));
      const a = el("b", "rv-n", String(d.counts[you][k]));
      const b = el("b", "rv-n", String(d.counts[opp][k]));
      a.style.color = d.counts[you][k] ? META[k].color : "";
      b.style.color = d.counts[opp][k] ? META[k].color : "";
      row.append(label, a, b);
      table.appendChild(row);
    });
    c.appendChild(table);

    const start = el("button", "btn primary big wide rv-start", "Start Review");
    start.type = "button";
    start.onclick = startMoves;
    S.refs.foot.appendChild(start);
    start.focus();

    if (!A.summary) A.summary = summaryLines(d);
    say(A.summary);
    drawBoard();
  }

  function who(name, color) {
    const w = el("span", "rv-who");
    w.append(pieceImg(color, "p"), el("span", "", name));
    return w;
  }
  function accBox(v) {
    return el("span", "rv-accbox", v === null ? "–" : v.toFixed(1));
  }

  function startMoves() {
    S.phase = "moves";
    S.ply = 0;
    S.atEnd = false;
    buildMovesUI();
    update();
  }

  function buildMovesUI() {
    const d = S.data;
    const c = S.refs.content;
    c.innerHTML = "";
    const actions = el("div", "rv-actions");
    const best = el("button", "btn raise", "Best");
    best.type = "button";
    best.onclick = onBest;
    const next = el("button", "btn primary", "Next");
    next.type = "button";
    next.onclick = () => step(1);
    actions.append(best, next);
    S.refs.actions = { best, next };

    const list = el("div", "rv-moves");
    S.refs.list = list;
    for (let i = 0; i < d.moves.length; i += 2) {
      list.appendChild(el("span", "rv-num", i / 2 + 1 + "."));
      list.appendChild(moveCell(d.moves[i]));
      list.appendChild(d.moves[i + 1] ? moveCell(d.moves[i + 1]) : el("span"));
    }
    c.append(actions, list, graphEl(true));

    const foot = S.refs.foot;
    foot.innerHTML = "";
    const nav = el("div", "rv-nav");
    const mk = (label, svg, fn) => {
      const b = el("button", "tab");
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.title = label;
      b.innerHTML = svg;
      b.onclick = fn;
      return b;
    };
    const ic = (p) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + p + '" fill="currentColor"/></svg>';
    const first = mk("First move", ic("M6 6h2v12H6zm3.5 6l8.5 6V6z"), () => go(0));
    const prev = mk("Previous move", ic("M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z"), () => step(-1));
    const play = mk("Play or pause", ic("M8 5v14l11-7z"), togglePlay);
    const fwd = mk("Next move", ic("M8.6 16.6 10 18l6-6-6-6-1.4 1.4L13.2 12z"), () => step(1));
    const last = mk("Last move", ic("M16 6h2v12h-2zM6 18l8.5-6L6 6z"), () => go(d.moves.length));
    S.refs.play = play;
    S.refs.navBtns = { first, prev, fwd, last };
    nav.append(first, prev, play, fwd, last);
    foot.appendChild(nav);
  }

  function moveCell(m) {
    const b = el("button", "rv-mv");
    b.type = "button";
    b.dataset.ply = String(m.ply);
    b.append(icon(m.cls), el("span", "", m.san));
    b.onclick = () => go(m.ply);
    return b;
  }

  function update() {
    const d = S.data;
    const n = d.moves.length;

    if (S.ply === 0) {
      say(pick("startReview", "any"));
    } else if (S.atEnd) {
      say(pick("endReview", "any"));
    } else {
      const m = d.moves[S.ply - 1];
      const mine = m.color === d.playerColor;
      const head = el("div", "rv-bubhead");
      head.append(icon(m.cls));
      const t = el("span", "rv-title");
      t.append(el("b", "", m.san), document.createTextNode(" is " + (m.lastBook ? "the last book move" : META[m.cls].title)));
      head.append(t, el("span", "rv-chip", m.evalText));
      const box = el("div");
      box.appendChild(head);
      if (m.opening && (m.lastBook || S.ply === 1)) box.appendChild(el("div", "rv-opening", m.opening.name));
      if (m.bestSan && ["inaccuracy", "mistake", "miss", "blunder"].includes(m.cls)) {
        box.appendChild(el("div", "rv-better", (mine ? "Better: " : "Their better move: ") + m.bestSan));
      }
      const line = lineFor(S.ply);
      S.refs.bubble.innerHTML = "";
      S.refs.bubble.appendChild(box);
      S.refs.bubble.appendChild(el("p", "rv-say", line.text));
      speak([line]);
    }

    const b = S.refs.navBtns;
    b.first.disabled = b.prev.disabled = S.ply === 0;
    b.fwd.disabled = b.last.disabled = S.ply === n && S.atEnd;
    const a = S.refs.actions;
    a.best.disabled = S.ply === 0 || S.atEnd;
    a.next.textContent = S.atEnd ? "Finish" : "Next";
    S.refs.play.classList.toggle("on", !!S.playing);

    S.refs.list.querySelectorAll(".rv-mv").forEach((x) => {
      const on = Number(x.dataset.ply) === S.ply && !S.atEnd;
      x.classList.toggle("cur", on);
      if (on) x.scrollIntoView({ block: "nearest" });
    });
    moveCursor();
    drawBoard();
  }

  function go(ply) {
    stopPlay();
    S.showBest = false;
    S.atEnd = false;
    S.ply = Math.max(0, Math.min(S.data.moves.length, ply));
    update();
  }

  function step(dir) {
    const n = S.data.moves.length;
    if (dir > 0 && S.ply === n) {
      if (S.atEnd) {
        close();
        return;
      }
      stopPlay();
      S.atEnd = true;
      S.showBest = false;
      update();
      return;
    }
    if (dir < 0 && S.atEnd) {
      S.atEnd = false;
      update();
      return;
    }
    go(S.ply + dir);
  }

  function togglePlay() {
    if (S.playing) {
      stopPlay();
      return;
    }
    const n = S.data.moves.length;
    if (S.ply >= n) S.ply = 0;
    S.atEnd = false;
    S.refs.play.classList.add("on");
    const tick = () => {
      if (S.ply >= S.data.moves.length) {
        stopPlay();
        return;
      }
      S.showBest = false;
      S.ply++;
      update();
      S.playing = setTimeout(tick, 2600);
    };
    S.playing = setTimeout(tick, 0);
  }

  function stopPlay() {
    if (S.playing) clearTimeout(S.playing);
    S.playing = null;
    if (S.refs.play) S.refs.play.classList.remove("on");
  }

  function onBest() {
    if (S.ply === 0) return;
    const m = S.data.moves[S.ply - 1];
    const line = m.bestUci ? pick("showBest", "any") : pick("noBest", "any");
    S.showBest = !!m.bestUci;
    S.refs.bubble.querySelector(".rv-say").textContent = line.text;
    speak([line]);
    drawBoard();
  }

  function open() {
    if (!eligible() || S.active) return;
    closeOver();
    stopVoice();
    S.active = true;
    S.data = null;
    S.ply = 0;
    S.showBest = false;
    S.atEnd = false;
    S.lineCache = {};
    const oldDesk = document.querySelector("#gameScreen .desk:not(.review)");
    S.oldDesk = oldDesk;
    if (oldDesk) oldDesk.hidden = true;
    S.desk = buildDesk();
    if (oldDesk) oldDesk.after(S.desk);
    document.addEventListener("keydown", onKey);
    if (A.status === "done") {
      S.data = A.data;
      showSummary();
    } else {
      showAnalyzing();
      if (A.status !== "running") startAnalysis();
    }
  }

  function close() {
    if (!S.active) return;
    S.active = false;
    clearInterval(S.analyzeTimer);
    stopPlay();
    stopVoice();
    document.removeEventListener("keydown", onKey);
    if (S.desk) S.desk.remove();
    if (S.oldDesk) S.oldDesk.hidden = false;
    S.desk = null;
    S.phase = "idle";
    S.showBest = false;
    boardEl.classList.remove("rv");
    render();
  }

  function onKey(e) {
    if (!S.active || S.phase !== "moves") return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(S.data.moves.length);
    }
  }

  let overBtn = null;
  let deskBtn = null;
  function makeButtons() {
    const actions = document.querySelector("#overDialog .over-actions");
    if (actions) {
      overBtn = el("button", "btn primary rv-open");
      overBtn.type = "button";
      overBtn.hidden = true;
      overBtn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2"/>' + GLYPHS.star.replace(/#fff/g, "currentColor") + "</svg><span>Game Review</span>";
      overBtn.onclick = open;
      actions.prepend(overBtn);
    }
    const result = $("resultBtn");
    if (result) {
      deskBtn = el("button", "btn raise wide", "Game review");
      deskBtn.type = "button";
      deskBtn.hidden = true;
      deskBtn.onclick = open;
      result.after(deskBtn);
    }
    buildOverBlock();

    const dlg = $("overDialog");
    if (dlg && window.MutationObserver) {
      let wasOpen = dlg.open;
      new MutationObserver(() => {
        if (dlg.open === wasOpen) return;
        wasOpen = dlg.open;
        if (dlg.open) refreshOver();
        else if (!S.active) stopVoice();
      }).observe(dlg, { attributes: true, attributeFilter: ["open"] });
    }
    const vt = $("coachVoiceToggle");
    if (vt)
      vt.addEventListener("change", () => {
        if (!vt.checked) stopVoice();
        updateVoiceButtons();
      });
  }

  function sync() {
    const ok = eligible();
    if (overBtn) overBtn.hidden = !ok;
    if (deskBtn) deskBtn.hidden = !ok;
    if (!ok) {
      if (A.status !== "idle" && !S.active) cancelAnalysis(true);
      return;
    }
    const auto = $("autoReviewToggle") ? $("autoReviewToggle").checked : true;
    if (auto && (A.status === "idle" || A.key !== gameKey())) startAnalysis();
    refreshOver();
  }

  makeButtons();

  root.Review = {
    get active() {
      return S.active;
    },
    open,
    close,
    sync,
    draw: drawBoard,
    core,
  };
})(typeof window !== "undefined" ? window : globalThis);