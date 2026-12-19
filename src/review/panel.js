import { coord, dispXY, orientation, pieceImg, render } from "../board/render.js";
import { FILES, NAMES } from "../config.js";
import { $, boardEl, el } from "../dom.js";
import { engineName } from "../engine/manager.js";
import { setEvalBar } from "../engine/readout.js";
import { A, eligible, startAnalysis, summaryLines } from "./analysis.js";
import { avatar, pick, speak, stopVoice } from "./coach.js";
import { CLASSES } from "./core.js";
import { META, icon, iconHTML } from "./icons.js";
import { toggleVoice, updateVoiceButtons } from "./voice-ui.js";
import { game } from "../state.js";
import { closeOver } from "../ui/gameover.js";

export const S = {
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

export function drawBoard() {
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
      sq.setAttribute(
        "aria-label",
        name +
          (piece
            ? ", " + (piece.color === "w" ? "white " : "black ") + NAMES[piece.type]
            : ", empty")
      );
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
    '<line x1="' +
    (x1 + ux * 0.18) +
    '" y1="' +
    (y1 + uy * 0.18) +
    '" x2="' +
    sx +
    '" y2="' +
    sy +
    '" stroke="#81b64c" stroke-opacity=".85" stroke-width=".2" stroke-linecap="round"/>' +
    '<polygon points="' +
    x2 +
    "," +
    y2 +
    " " +
    (sx + nx) +
    "," +
    (sy + ny) +
    " " +
    (sx - nx) +
    "," +
    (sy - ny) +
    '" fill="#81b64c" fill-opacity=".85"/>';
  boardEl.appendChild(svg);
}

const BAD = ["inaccuracy", "mistake", "miss", "blunder"];

function linesFor(ply) {
  if (S.lineCache[ply]) return S.lineCache[ply];
  const d = S.data;
  const m = d.moves[ply - 1];
  const mine = m.color === d.playerColor;
  const side = mine ? "me" : "them";
  const chance = (p) => Math.random() < p;
  const lines = [];

  if (m.mate) {
    lines.push(pick("event", mine ? "mateMe" : "mateThem"));
  } else {
    const winMe = (x) => (d.playerColor === "w" ? x : 100 - x);
    const before = winMe(d.graph[ply - 1]);
    const after = winMe(d.graph[ply]);
    const bad = m.cls === "mistake" || m.cls === "blunder" || m.cls === "miss";
    let first;
    if (m.book) first = m.lastBook ? pick("lastBook", "any") : pick("book", "any");
    else if (mine && bad && before >= 70 && after < 45 && chance(0.5))
      first = pick("swing", "threwAway");
    else if (mine && !bad && before <= 30 && after >= 48 && chance(0.7))
      first = pick("swing", "comeback");
    else if (!mine && bad && 100 - before >= 70 && 100 - after < 45 && chance(0.5))
      first = pick("swing", "theyThrewAway");
    else if (!mine && !bad && 100 - before <= 30 && 100 - after >= 48 && chance(0.6))
      first = pick("swing", "theyComeback");
    else if (m.phaseStart && !bad && chance(0.6)) first = pick("phase", m.phaseStart);
    else first = pick(m.cls, side);
    lines.push(first);

    if (BAD.includes(m.cls)) {
      if (m.problem) lines.push(pick("problem", side + "_" + m.problem));
      if (m.bestIdea && m.bestIdea !== "other" && (m.cls === "miss" || chance(0.6)))
        lines.push(pick("why", m.bestIdea));
    } else if (m.idea && m.idea !== "other") {
      const p = m.cls === "brilliant" || m.cls === "great" ? 1 : m.book ? 0.7 : 0.6;
      if (chance(p)) lines.push(pick("idea", side + "_" + m.idea));
    }
  }
  S.lineCache[ply] = lines.filter((l) => l.text);
  return S.lineCache[ply];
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
      dots +=
        '<circle cx="' +
        x(m.ply).toFixed(1) +
        '" cy="' +
        y(d.graph[m.ply]).toFixed(1) +
        '" r="4.2" fill="' +
        META[m.cls].color +
        '" stroke="#262421" stroke-width="1.5"/>';
    }
  });
  const wrap = el("div", "rv-graph");
  wrap.innerHTML =
    '<svg viewBox="0 0 ' +
    W +
    " " +
    H +
    '" role="img" aria-label="Evaluation graph"><rect width="' +
    W +
    '" height="' +
    H +
    '" fill="#403d39"/>' +
    '<path d="' +
    path +
    '" fill="#f1eee6"/>' +
    '<line x1="0" x2="' +
    W +
    '" y1="' +
    H / 2 +
    '" y2="' +
    H / 2 +
    '" stroke="#8a8782" stroke-opacity=".6" stroke-width="1"/>' +
    dots +
    '<line class="rv-cursor" x1="0" x2="0" y1="0" y2="' +
    H +
    '" stroke="#e8a33d" stroke-width="2"/></svg>';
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

export function onAnalysisUpdate() {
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
  const next = el("button", "btn primary", "Next");
  next.type = "button";
  next.onclick = () => step(1);
  actions.append(next);
  S.refs.actions = { next };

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
  const ic = (p) =>
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + p + '" fill="currentColor"/></svg>';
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
    t.append(
      el("b", "", m.san),
      document.createTextNode(" is " + (m.lastBook ? "the last book move" : META[m.cls].title))
    );
    head.append(t, el("span", "rv-chip", m.evalText));
    const box = el("div");
    box.appendChild(head);
    if (m.opening && (m.lastBook || S.ply === 1))
      box.appendChild(el("div", "rv-opening", m.opening.name));
    if (m.bestSan && ["inaccuracy", "mistake", "miss", "blunder"].includes(m.cls)) {
      box.appendChild(
        el("div", "rv-better", (mine ? "Better move: " : "Their better move: ") + m.bestSan)
      );
    }
    const lines = linesFor(S.ply);
    S.refs.bubble.innerHTML = "";
    S.refs.bubble.appendChild(box);
    lines.forEach((line) => S.refs.bubble.appendChild(el("p", "rv-say", line.text)));
    speak(lines);
    S.showBest = BAD.includes(m.cls) && !!m.bestUci;
  }

  const b = S.refs.navBtns;
  b.first.disabled = b.prev.disabled = S.ply === 0;
  b.fwd.disabled = b.last.disabled = S.ply === n && S.atEnd;
  const a = S.refs.actions;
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

export function open() {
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
