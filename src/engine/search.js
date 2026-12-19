import { runPremove } from "../board/premove.js";
import { moveAnim, reducedMotion, render } from "../board/render.js";
import { $ } from "../dom.js";
import { applyOptions, curEngine, send, spawn, thinkTime } from "./manager.js";
import { checkGameOver } from "../game/moves.js";
import { playSound } from "../sound.js";
import { game, state } from "../state.js";
import { updateStatus } from "../ui/status.js";

function startThink() {
  const t = $("think");
  t.style.setProperty("--t", thinkTime() + "ms");
  t.classList.remove("on");
  void t.offsetWidth;
  t.classList.add("on");
}

function stopThink() {
  $("think").classList.remove("on");
}

export function maybeEngineMove() {
  const e = curEngine();
  if (!e || !e.ready || state.searching || game.game_over()) return;
  if ($("gameScreen").hidden || state.freeMode || state.paused) return;
  if (state.mode === "pve" && game.turn() === state.playerColor) return;
  state.searching = true;
  updateStatus();
  startThink();
  if (e.dirty) applyOptions(e);
  send(e, positionCmd());
  send(e, "go movetime " + thinkTime());
}

export function stopSearch() {
  if (!state.searching) return;
  const e = curEngine();
  if (e.kind === "nova") {
    e.worker.terminate();
    spawn(e);
    applyOptions(e);
  } else {
    send(e, "stop");
    e.ignoreBest++;
  }
  state.searching = false;
  stopThink();
}

export function onBestMove(e, line) {
  if (e.ignoreBest > 0) {
    e.ignoreBest--;
    return;
  }
  if (e !== curEngine() || !state.searching) return;
  state.searching = false;
  stopThink();
  const uci = line.split(" ")[1];
  if (!uci || uci === "(none)") {
    updateStatus();
    return;
  }
  const m = game.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4] || undefined,
  });
  if (m) {
    state.lastMove = { from: m.from, to: m.to };
    playSound("move");
  }
  state.selected = null;
  state.targets = [];
  render(null, m ? moveAnim(m) : null);
  checkGameOver();
  if (state.mode === "eve") maybeEngineMove();
  else if (state.premoves.length) setTimeout(runPremove, reducedMotion() ? 0 : 220);
}

function positionCmd() {
  const hdr = game.header();
  const startFen = hdr && hdr.FEN ? hdr.FEN : null;
  const hist = game.history({ verbose: true });
  const t = startFen ? new Chess(startFen) : new Chess();
  hist.forEach((m) => t.move({ from: m.from, to: m.to, promotion: m.promotion }));
  if (t.fen() !== game.fen()) return "position fen " + game.fen();
  const moves = hist.map((m) => m.from + m.to + (m.promotion || ""));
  return (
    "position " +
    (startFen ? "fen " + startFen : "startpos") +
    (moves.length ? " moves " + moves.join(" ") : "")
  );
}
