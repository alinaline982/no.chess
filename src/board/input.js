import { clearPremoves, preMovesFrom, premovePosition, premoving, setPremove } from "./premove.js";
import { hidePromo, showPromo } from "./promotion.js";
import { pieceImg, reducedMotion, render, squareAt } from "./render.js";
import { boardEl } from "../dom.js";
import { curReady } from "../engine/manager.js";
import { freeMove, removePiece } from "../game/freeplay.js";
import { makeMove } from "../game/moves.js";
import { game, state } from "../state.js";

function canPlay() {
  if (state.freeMode) return true;
  if (state.mode === "eve") return false;
  if (premoving()) return true;
  return curReady() && !state.searching && !game.game_over() && game.turn() === state.playerColor;
}

function movesFrom(name) {
  if (premoving()) return preMovesFrom(name);
  return game.moves({ square: name, verbose: true }).map((m) => m.to);
}

function onSquare(name, viaKeyboard) {
  if (!canPlay()) return;
  hidePromo();

  if (state.selected && canTarget(name, false)) {
    tryMove(state.selected, name, true);
    return;
  }

  const piece = pieceAt(name);
  const hadSelection = !!state.selected;
  if (piece && (state.freeMode || piece.color === state.playerColor)) {
    state.selected = name;
    state.targets = state.freeMode ? [] : movesFrom(name);
  } else {
    if (!hadSelection) state.premoves = [];
    state.selected = null;
    state.targets = [];
  }
  render(viaKeyboard ? name : null);
}

function tryMove(from, to, animate) {
  if (state.freeMode) {
    freeMove(from, to, animate);
    return;
  }
  if (premoving()) {
    setPremove(from, to, animate);
    return;
  }
  const found = game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!found.length) return;
  if (found.some((m) => m.flags.includes("p"))) showPromo(from, to, animate);
  else makeMove(from, to, undefined, animate);
}

function cancelDrag(e) {
  if (!state.drag || e.pointerId !== state.drag.id) return;
  const d = state.drag;
  state.drag = null;
  if (!d.active) return;
  boardEl.classList.remove("dragging");
  setHover(d, null);
  snapBack(d);
}

function startDrag() {
  const d = state.drag;
  const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
  const pieceEl = fromEl && fromEl.querySelector(".piece");
  if (!pieceEl) {
    state.drag = null;
    return;
  }
  const size = fromEl.getBoundingClientRect().width;
  const ghost = document.createElement("div");
  ghost.className = "piece drag-ghost";
  ghost.appendChild(pieceImg(d.piece.color, d.piece.type));
  ghost.style.width = size + "px";
  ghost.style.height = size + "px";
  document.body.appendChild(ghost);
  fromEl.classList.add("dragging-from");
  boardEl.classList.add("dragging");
  d.ghost = ghost;
  d.size = size;
  d.hover = null;
  d.active = true;
}

function moveGhost(x, y) {
  const d = state.drag;
  d.ghost.style.transform =
    "translate(" + (x - d.size / 2) + "px, " + (y - d.size / 2) + "px) scale(1.1)";
  const sq = squareAt(x, y);
  setHover(d, sq && canTarget(sq, true) ? sq : null);
}

function setHover(d, sq) {
  if (d.hover === sq) return;
  if (d.hover) {
    const old = boardEl.querySelector('[data-sq="' + d.hover + '"]');
    if (old) old.classList.remove("hover");
  }
  if (sq) {
    const el = boardEl.querySelector('[data-sq="' + sq + '"]');
    if (el) el.classList.add("hover");
  }
  d.hover = sq;
}

function snapBack(d) {
  const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
  const ghost = d.ghost;
  const done = () => {
    ghost.remove();
    if (fromEl) fromEl.classList.remove("dragging-from");
  };
  if (!fromEl || reducedMotion()) {
    done();
    return;
  }
  const r = fromEl.getBoundingClientRect();
  const anim = ghost.animate(
    [
      { transform: ghost.style.transform },
      { transform: "translate(" + r.left + "px, " + r.top + "px) scale(1)" },
    ],
    { duration: 160, easing: "ease-out" }
  );
  anim.onfinish = done;
  anim.oncancel = done;
}

function pieceAt(name) {
  if (state.freeMode) return state.freePieces[name] || null;
  if (premoving() && state.premoves.length) return premovePosition().get(name);
  return game.get(name);
}

export function canTarget(name, drop) {
  if (state.freeMode)
    return !!state.selected && name !== state.selected && (drop || !state.freePieces[name]);
  return state.targets.includes(name);
}

export function initBoardInput() {
  boardEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const delBtn = e.target.closest && e.target.closest(".del");
    if (delBtn) {
      e.preventDefault();
      removePiece(delBtn.parentElement.dataset.sq);
      return;
    }
    if (state.drag || !canPlay()) return;
    const name = squareAt(e.clientX, e.clientY);
    if (!name) return;
    hidePromo();

    if (state.selected && canTarget(name, false)) {
      e.preventDefault();
      tryMove(state.selected, name, true);
      return;
    }

    const piece = pieceAt(name);
    const hadSelection = !!state.selected;
    if (piece && (state.freeMode || piece.color === state.playerColor)) {
      e.preventDefault();
      state.selected = name;
      state.targets = state.freeMode ? [] : movesFrom(name);
      state.drag = {
        id: e.pointerId,
        from: name,
        piece,
        x0: e.clientX,
        y0: e.clientY,
        active: false,
      };
      try {
        boardEl.setPointerCapture(e.pointerId);
      } catch {}
      render();
    } else {
      if (!hadSelection) state.premoves = [];
      state.selected = null;
      state.targets = [];
      render();
    }
  });

  boardEl.addEventListener("pointermove", (e) => {
    if (!state.drag || e.pointerId !== state.drag.id) return;
    if (!state.drag.active) {
      if (Math.hypot(e.clientX - state.drag.x0, e.clientY - state.drag.y0) < 5) return;
      startDrag();
      if (!state.drag) return;
    }
    moveGhost(e.clientX, e.clientY);
  });

  boardEl.addEventListener("pointerup", (e) => {
    if (!state.drag || e.pointerId !== state.drag.id) return;
    const d = state.drag;
    state.drag = null;
    if (!d.active) return;
    boardEl.classList.remove("dragging");
    setHover(d, null);
    const to = squareAt(e.clientX, e.clientY);
    if (to && canTarget(to, true)) {
      d.ghost.remove();
      const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
      if (fromEl) fromEl.classList.remove("dragging-from");
      tryMove(d.from, to, false);
    } else {
      snapBack(d);
    }
  });

  boardEl.addEventListener("pointercancel", cancelDrag);

  boardEl.addEventListener("contextmenu", (e) => {
    if (!state.premoves.length) return;
    e.preventDefault();
    state.selected = null;
    state.targets = [];
    clearPremoves();
  });

  boardEl.addEventListener("lostpointercapture", cancelDrag);

  boardEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.closest && e.target.closest(".del")) return;
    const sq = e.target.closest && e.target.closest(".sq");
    if (!sq) return;
    e.preventDefault();
    onSquare(sq.dataset.sq, true);
  });

  boardEl.addEventListener("click", (e) => {
    if (e.detail !== 0) return;
    const del = e.target.closest && e.target.closest(".del");
    if (del) {
      removePiece(del.parentElement.dataset.sq);
      return;
    }
    const sq = e.target.closest && e.target.closest(".sq");
    if (sq) onSquare(sq.dataset.sq, true);
  });
}
