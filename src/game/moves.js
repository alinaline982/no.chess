import { moveAnim, reducedMotion, render } from "../board/render.js";
import { $ } from "../dom.js";
import { maybeEngineMove } from "../engine/search.js";
import { playSound } from "../sound.js";
import { game, state } from "../state.js";
import { showOver } from "../ui/gameover.js";

export function makeMove(from, to, promotion, animate) {
  const m = game.move({ from, to, promotion });
  if (!m) return;
  playSound("move");
  state.lastMove = { from: m.from, to: m.to };
  state.selected = null;
  state.targets = [];
  render(null, animate ? moveAnim(m) : moveAnim(m).slice(1));
  checkGameOver();
  maybeEngineMove();
}

export function checkGameOver() {
  clearTimeout(state.overTimer);
  if (!game.game_over() || state.overDone || $("gameScreen").hidden) return;
  state.overTimer = setTimeout(showOver, reducedMotion() ? 200 : 700);
}
