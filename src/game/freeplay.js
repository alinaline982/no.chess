import { clearPremoves } from "../board/premove.js";
import { hidePromo } from "../board/promotion.js";
import { pieceImg, render } from "../board/render.js";
import { FILES, NAMES } from "../config.js";
import { $ } from "../dom.js";
import { activeEngines, engineName, send } from "../engine/manager.js";
import { resetReadout } from "../engine/readout.js";
import { maybeEngineMove, stopSearch } from "../engine/search.js";
import { checkGameOver } from "./moves.js";
import { game, state } from "../state.js";
import { closeOver } from "../ui/gameover.js";

export function freeGrid() {
  const g = [];
  for (let r = 0; r < 8; r++) {
    const row = [];
    for (let f = 0; f < 8; f++) row.push(state.freePieces[FILES[f] + (8 - r)] || null);
    g.push(row);
  }
  return g;
}

function setFreeUI() {
  $("moveBtn").classList.toggle("on", state.freeMode);
  $("moveBtn").setAttribute("aria-pressed", String(state.freeMode));
  $("undoBtn").disabled = state.freeMode;
  $("topAdd").hidden = !state.freeMode;
  $("bottomAdd").hidden = !state.freeMode;
}

function enterFree() {
  if (state.freeMode || $("gameScreen").hidden) return;
  state.premoves = [];
  stopSearch();
  hidePromo();
  closeOver();
  state.freePieces = {};
  game.board().forEach((row, r) =>
    row.forEach((p, f) => {
      if (p) state.freePieces[FILES[f] + (8 - r)] = { type: p.type, color: p.color };
    })
  );
  state.freeNextMine = game.turn() === state.playerColor;
  state.freeMode = true;
  state.selected = null;
  state.targets = [];
  setFreeUI();
  render();
}

export function leaveFree() {
  state.freeMode = false;
  state.freePieces = {};
  closePick();
  if ($("freeDialog").open) $("freeDialog").close();
  setFreeUI();
}

export function freeMove(from, to, animate) {
  const p = state.freePieces[from];
  if (!p || from === to) return;
  state.freePieces[to] = p;
  delete state.freePieces[from];
  state.selected = null;
  render(null, animate ? [{ from, to }] : null);
}

export function removePiece(name) {
  if (!state.freeMode || !state.freePieces[name]) return;
  delete state.freePieces[name];
  if (state.selected === name) state.selected = null;
  render();
}

function addPiece(color, type) {
  let best = null;
  let bestD = Infinity;
  for (let f = 0; f < 8; f++) {
    for (let r = 1; r <= 8; r++) {
      const name = FILES[f] + r;
      if (state.freePieces[name]) continue;
      const d = Math.hypot(f - 3.5, r - 4.5);
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
  }
  if (!best) return;
  state.freePieces[best] = { type, color };
  state.selected = best;
  render();
}

function closePick() {
  document.querySelectorAll(".pick").forEach((p) => (p.hidden = true));
  document.querySelectorAll(".add-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
}

function togglePick(tag) {
  const pick = tag.querySelector(".pick");
  if (!pick.hidden) {
    closePick();
    return;
  }
  closePick();
  const color = tag.dataset.side;
  pick.innerHTML = "";
  pick.dataset.color = color;
  ["q", "r", "b", "n", "p", "k"].forEach((t, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pick-item " + (i % 2 === 0 ? "light" : "dark");
    b.setAttribute("aria-label", "Add " + (color === "w" ? "white " : "black ") + NAMES[t]);
    b.appendChild(pieceImg(color, t));
    b.onclick = () => {
      closePick();
      addPiece(color, t);
    };
    pick.appendChild(b);
  });
  pick.hidden = false;
  tag.querySelector(".add-btn").setAttribute("aria-expanded", "true");
  pick.firstChild.focus();
}

function buildFen(turn) {
  const rows = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = state.freePieces[FILES[f] + rank];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p.color === "w" ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const at = (sq, c, t) => {
    const p = state.freePieces[sq];
    return !!p && p.color === c && p.type === t;
  };
  let cs = "";
  if (at("e1", "w", "k") && at("h1", "w", "r")) cs += "K";
  if (at("e1", "w", "k") && at("a1", "w", "r")) cs += "Q";
  if (at("e8", "b", "k") && at("h8", "b", "r")) cs += "k";
  if (at("e8", "b", "k") && at("a8", "b", "r")) cs += "q";
  return rows.join("/") + " " + turn + " " + (cs || "-") + " - 0 1";
}

function validateFree(turn) {
  const all = Object.keys(state.freePieces).map((k) => state.freePieces[k]);
  const count = (c, t) => all.filter((p) => p.color === c && p.type === t).length;
  if (count("w", "k") !== 1 || count("b", "k") !== 1) return "Each side needs exactly one king.";
  const badPawn = Object.keys(state.freePieces).some(
    (sq) => state.freePieces[sq].type === "p" && (sq[1] === "1" || sq[1] === "8")
  );
  if (badPawn) return "Pawns can't sit on the first or last rank.";
  const other = turn === "w" ? "b" : "w";
  const t = new Chess();
  if (!t.load(buildFen(other))) return "That position isn't valid.";
  if (t.in_check()) return "The side that isn't moving can't be in check.";
  return "";
}

function openFreeDialog() {
  closePick();
  $("freeErr").textContent = "";
  $("freeEngLabel").textContent = state.mode === "eve" ? "Black" : engineName();
  $("freeMeLabel").textContent = state.mode === "eve" ? "White" : "You";
  document.querySelector(
    'input[name="freeNext"][value="' + (state.freeNextMine ? "me" : "engine") + '"]'
  ).checked = true;
  $("freeDialog").showModal();
}

function saveFree() {
  const next = document.querySelector('input[name="freeNext"]:checked').value;
  const turn = next === "me" ? state.playerColor : state.playerColor === "w" ? "b" : "w";
  const err = validateFree(turn);
  if (err) {
    $("freeErr").textContent = err;
    return;
  }
  if (!game.load(buildFen(turn))) {
    $("freeErr").textContent = "That position isn't valid.";
    return;
  }
  leaveFree();
  state.lastMove = null;
  state.selected = null;
  state.targets = [];
  state.overDone = false;
  resetReadout();
  activeEngines().forEach((e) => {
    send(e, "ucinewgame");
    send(e, "isready");
  });
  render();
  checkGameOver();
  maybeEngineMove();
}

function discardFree() {
  leaveFree();
  state.selected = null;
  state.targets = [];
  render();
  maybeEngineMove();
}

export function initFreeplay() {
  $("moveBtn").onclick = () => (state.freeMode ? openFreeDialog() : enterFree());

  $("topAdd").onclick = () => togglePick($("topTag"));

  $("bottomAdd").onclick = () => togglePick($("bottomTag"));

  $("freeSave").onclick = saveFree;

  $("freeDiscard").onclick = discardFree;

  $("freeClose").onclick = () => $("freeDialog").close();

  $("freeDialog").addEventListener("click", (e) => {
    if (e.target === $("freeDialog")) $("freeDialog").close();
  });

  document.addEventListener("pointerdown", (e) => {
    if (!(e.target.closest && e.target.closest(".side-tag"))) closePick();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePick();
      if (state.premoves.length) {
        state.selected = null;
        state.targets = [];
        clearPremoves();
      }
    }
  });
}
