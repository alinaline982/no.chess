import { canTarget } from "./input.js";
import { premovePosition, premoving } from "./premove.js";
import { FILES, NAMES } from "../config.js";
import { $, boardEl } from "../dom.js";
import { sideName } from "../engine/manager.js";
import { freeGrid } from "../game/freeplay.js";
import { drawReviewBoard, reviewActive, syncReview } from "../review/index.js";
import { game, state } from "../state.js";
import { saveGame } from "../storage.js";
import { updateStatus } from "../ui/status.js";

export function pieceImg(color, type) {
  const img = document.createElement("img");
  img.src = "pieces/" + color + type + ".png";
  img.alt = "";
  img.draggable = false;
  return img;
}

export function reducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function orientation() {
  return (state.playerColor === "w") !== state.flipped ? "w" : "b";
}

export function dispXY(name) {
  const f = FILES.indexOf(name[0]);
  const r = 8 - parseInt(name[1], 10);
  return orientation() === "w" ? { col: f, row: r } : { col: 7 - f, row: 7 - r };
}

export function squareAt(x, y) {
  const r = boardEl.getBoundingClientRect();
  if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const col = Math.floor(((x - r.left) / r.width) * 8);
  const row = Math.floor(((y - r.top) / r.height) * 8);
  const o = orientation();
  const f = o === "w" ? col : 7 - col;
  const rk = o === "w" ? row : 7 - row;
  return FILES[f] + (8 - rk);
}

export function moveAnim(m) {
  const list = [{ from: m.from, to: m.to }];
  if (m.flags.includes("k") || m.flags.includes("q")) {
    const rank = m.color === "w" ? "1" : "8";
    list.push(
      m.flags.includes("k")
        ? { from: "h" + rank, to: "f" + rank }
        : { from: "a" + rank, to: "d" + rank }
    );
  }
  return list;
}

function animateMoves(list) {
  if (reducedMotion()) return;
  list.forEach(({ from, to }) => {
    const sq = boardEl.querySelector('[data-sq="' + to + '"]');
    const el = sq && sq.querySelector(".piece");
    if (!el) return;
    const a = dispXY(from);
    const b = dispXY(to);
    const dx = a.col - b.col;
    const dy = a.row - b.row;
    const dur = Math.min(320, 130 + 40 * Math.hypot(dx, dy));
    sq.style.zIndex = "3";
    const anim = el.animate(
      [
        { transform: "translate(" + dx * 100 + "%, " + dy * 100 + "%)" },
        { transform: "translate(0, 0)" },
      ],
      { duration: dur, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)" }
    );
    const done = () => (sq.style.zIndex = "");
    anim.onfinish = done;
    anim.oncancel = done;
  });
}

export function render(focusSq, anim) {
  if (reviewActive()) {
    drawReviewBoard();
    return;
  }
  const o = orientation();
  const grid = state.freeMode
    ? freeGrid()
    : premoving() && state.premoves.length
      ? premovePosition().board()
      : game.board();
  const inCheckSq = !state.freeMode && game.in_check() ? findKing(game.turn()) : null;
  const myTurn =
    state.freeMode ||
    premoving() ||
    (state.mode === "pve" &&
      !state.searching &&
      !game.game_over() &&
      game.turn() === state.playerColor);
  boardEl.innerHTML = "";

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

      if (
        !state.freeMode &&
        state.lastMove &&
        (name === state.lastMove.from || name === state.lastMove.to)
      )
        sq.classList.add("last");
      if (name === state.selected) sq.classList.add("sel");
      if (name === inCheckSq) sq.classList.add("check");
      if (state.premoves.some((p) => name === p.from || name === p.to)) sq.classList.add("pre");
      if (!state.freeMode && state.targets.includes(name)) {
        sq.classList.add("target");
        if (piece) sq.classList.add("has-piece");
      }

      const mine = state.freeMode ? !!piece : piece && piece.color === state.playerColor;
      if (myTurn && (mine || canTarget(name, false))) {
        sq.tabIndex = 0;
        sq.setAttribute("role", "button");
      }
      if (myTurn && mine) sq.classList.add("playable");

      if (col === 0) sq.appendChild(coord("rank", String(8 - r)));
      if (row === 7) sq.appendChild(coord("file", FILES[f]));

      if (piece) {
        const p = document.createElement("span");
        p.className = "piece";
        p.appendChild(pieceImg(piece.color, piece.type));
        sq.appendChild(p);
        if (state.freeMode) {
          const del = document.createElement("button");
          del.type = "button";
          del.className = "del";
          del.setAttribute(
            "aria-label",
            "Remove " +
              (piece.color === "w" ? "white " : "black ") +
              NAMES[piece.type] +
              " on " +
              name
          );
          del.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-minus"/></svg>';
          sq.appendChild(del);
        }
      }

      boardEl.appendChild(sq);
    }
  }

  const top = $("topTag");
  const bottom = $("bottomTag");
  top.querySelector(".name").textContent = sideName(o === "w" ? "b" : "w");
  bottom.querySelector(".name").textContent = sideName(o);
  top.dataset.side = o === "w" ? "b" : "w";
  bottom.dataset.side = o;
  $("evalBar").classList.toggle("flipped", o === "b");
  $("resultBtn").hidden = state.freeMode || !game.game_over();
  syncReview();

  renderMoves();
  updateStatus();
  if (!$("gameScreen").hidden) saveGame();

  if (anim) animateMoves(anim);

  if (focusSq) {
    const el = boardEl.querySelector('[data-sq="' + focusSq + '"]');
    if (el) el.focus();
  }
}

export function coord(kind, text) {
  const s = document.createElement("span");
  s.className = "coord " + kind;
  s.textContent = text;
  return s;
}

function findKing(color) {
  const grid = game.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (p && p.type === "k" && p.color === color) return FILES[f] + (8 - r);
    }
  }
  return null;
}

function renderMoves() {
  const hist = game.history();
  const el = $("moves");
  el.innerHTML = "";
  for (let i = 0; i < hist.length; i += 2) {
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = i / 2 + 1 + ".";
    const w = document.createElement("span");
    w.textContent = hist[i];
    const b = document.createElement("span");
    b.textContent = hist[i + 1] || "";
    if (i === hist.length - 1) w.classList.add("cur");
    if (i + 1 === hist.length - 1) b.classList.add("cur");
    el.append(n, w, b);
  }
  el.scrollTop = el.scrollHeight;
}
