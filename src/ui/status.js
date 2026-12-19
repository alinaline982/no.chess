import { $ } from "../dom.js";
import { curReady, engineName, eveLabel } from "../engine/manager.js";
import { game, state } from "../state.js";

export function setStatus(t) {
  $("status").textContent = t;
}

export function updateStatus() {
  if (state.freeMode) {
    setStatus("Free move: drag pieces anywhere. Tap the icon again to finish.");
    return;
  }
  if (!curReady()) return;
  const isEve = state.mode === "eve";
  const name = engineName();
  if (game.in_checkmate()) {
    const loser = game.turn();
    if (isEve) setStatus("Checkmate. " + eveLabel(loser === "w" ? "b" : "w") + " wins.");
    else
      setStatus(
        loser === state.playerColor ? "Checkmate. " + name + " wins." : "Checkmate. You win!"
      );
  } else if (game.in_stalemate()) {
    setStatus("Draw by stalemate.");
  } else if (game.insufficient_material()) {
    setStatus("Draw by insufficient material.");
  } else if (game.in_threefold_repetition()) {
    setStatus("Draw by repetition.");
  } else if (game.in_draw()) {
    setStatus("Draw.");
  } else if (state.searching) {
    setStatus((isEve ? eveLabel(game.turn()) : name) + " is thinking…");
  } else if (isEve) {
    setStatus(eveLabel(game.turn()) + " to move.");
  } else {
    setStatus(game.in_check() ? "Your move. You are in check." : "Your move.");
  }
}
