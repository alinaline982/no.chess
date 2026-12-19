import { pieceImg } from "../board/render.js";
import { $ } from "../dom.js";
import { engineName, eveLabel } from "../engine/manager.js";
import { swapEveSides } from "../game/eve.js";
import { newGame } from "../game/session.js";
import { playSound } from "../sound.js";
import { game, state } from "../state.js";

export function showOver() {
  if (!game.game_over() || state.overDone || $("gameScreen").hidden) return;
  state.overDone = true;
  const name = engineName();
  const icon = $("overIcon");
  icon.className = "over-icon";
  icon.textContent = "";
  let title, sub;

  if (state.mode === "eve" && game.in_checkmate()) {
    const winner = game.turn() === "w" ? "b" : "w";
    playSound("victory");
    title = eveLabel(winner) + " wins";
    sub = "By checkmate";
    icon.appendChild(pieceImg(winner, "k"));
  } else if (game.in_checkmate()) {
    const youWon = game.turn() !== state.playerColor;
    playSound(youWon ? "victory" : "defeat");
    title = youWon ? "You beat " + name + "!" : name + " wins";
    sub = "By checkmate";
    if (youWon) {
      icon.textContent = "🏆";
    } else {
      icon.appendChild(pieceImg(state.playerColor === "w" ? "b" : "w", "k"));
    }
  } else {
    title = "It's a draw";
    sub = game.in_stalemate()
      ? "By stalemate"
      : game.insufficient_material()
        ? "By insufficient material"
        : game.in_threefold_repetition()
          ? "By repetition"
          : "By the fifty-move rule";
    icon.textContent = "½";
  }

  $("overTitle").textContent = title;
  $("overSub").textContent = sub;
  if (!$("overDialog").open) $("overDialog").showModal();
  $("overRematch").focus();
}

export function closeOver() {
  clearTimeout(state.overTimer);
  if ($("overDialog").open) $("overDialog").close();
}

export function initGameOver() {
  $("overClose").onclick = closeOver;

  $("overNew").onclick = () => {
    closeOver();
    newGame();
  };

  $("resultBtn").onclick = () => {
    state.overDone = false;
    showOver();
  };

  $("overRematch").onclick = () => {
    if (state.mode === "eve") swapEveSides();
    else state.playerColor = state.playerColor === "w" ? "b" : "w";
    newGame();
  };
}
