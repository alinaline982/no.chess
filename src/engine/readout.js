import { $ } from "../dom.js";
import { game } from "../state.js";

export function parseInfo(line) {
  const depth = (line.match(/ depth (\d+)/) || [])[1];
  const cp = line.match(/ score cp (-?\d+)/);
  const mate = line.match(/ score mate (-?\d+)/);
  if (!depth) return;
  const flip = game.turn() === "w" ? 1 : -1;
  $("depthVal").textContent = depth;

  if (cp) {
    const centipawns = parseInt(cp[1], 10) * flip;
    const v = centipawns / 100;
    $("evalVal").textContent = (v > 0 ? "+" : "") + v.toFixed(2);
    setEvalBar(100 / (1 + Math.exp(-centipawns / 250)));
  } else if (mate) {
    const m = parseInt(mate[1], 10) * flip;
    $("evalVal").textContent = (m > 0 ? "+M" : "-M") + Math.abs(m);
    setEvalBar(m > 0 ? 100 : 0);
  }
}

export function setEvalBar(whitePercent) {
  $("evalFill").style.height = Math.max(2, Math.min(98, whitePercent)) + "%";
}

export function resetReadout() {
  $("depthVal").textContent = "–";
  $("evalVal").textContent = "–";
  setEvalBar(50);
}
