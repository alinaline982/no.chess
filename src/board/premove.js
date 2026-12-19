import { render } from "./render.js";
import { $ } from "../dom.js";
import { makeMove } from "../game/moves.js";
import { game, state } from "../state.js";

export function premoving() {
  return (
    !state.freeMode &&
    state.mode === "pve" &&
    !state.paused &&
    !game.game_over() &&
    game.turn() !== state.playerColor &&
    $("premoveToggle").checked &&
    !$("gameScreen").hidden
  );
}

function flipToPlayer(fen) {
  const parts = fen.split(" ");
  parts[1] = state.playerColor;
  parts[3] = "-";
  return parts.join(" ");
}

export function premovePosition() {
  let t = new Chess(flipToPlayer(game.fen()));
  for (let i = 0; i < state.premoves.length; i++) {
    const m = t.move({ from: state.premoves[i].from, to: state.premoves[i].to, promotion: "q" });
    if (!m) {
      state.premoves = state.premoves.slice(0, i);
      break;
    }
    t = new Chess(flipToPlayer(t.fen()));
  }
  return t;
}

export function preMovesFrom(name) {
  return premovePosition()
    .moves({ square: name, verbose: true })
    .map((m) => m.to);
}

export function setPremove(from, to, animate) {
  state.premoves.push({ from, to });
  state.selected = null;
  state.targets = [];
  render(null, animate ? [{ from, to }] : null);
}

export function clearPremoves() {
  if (!state.premoves.length) return;
  state.premoves = [];
  render();
}

export function runPremove() {
  const pm = state.premoves.shift();
  if (!pm) return;
  if (state.freeMode || state.paused || game.game_over() || game.turn() !== state.playerColor) {
    state.premoves = [];
    render();
    return;
  }
  const found = game.moves({ square: pm.from, verbose: true }).find((m) => m.to === pm.to);
  if (!found) {
    state.premoves = [];
    render();
    return;
  }
  makeMove(pm.from, pm.to, found.flags.includes("p") ? "q" : undefined, false);
}
