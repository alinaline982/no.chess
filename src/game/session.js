import { hidePromo } from "../board/promotion.js";
import { render } from "../board/render.js";
import { EVE_KEY, GAME_KEY } from "../config.js";
import { $ } from "../dom.js";
import { activeEngines, applyOptions, curReady, eveReady, send } from "../engine/manager.js";
import { resetReadout } from "../engine/readout.js";
import { maybeEngineMove, stopSearch } from "../engine/search.js";
import { refreshEveStart } from "./eve.js";
import { leaveFree } from "./freeplay.js";
import { engines, game, state } from "../state.js";
import { load, store } from "../storage.js";
import { closeOver } from "../ui/gameover.js";
import { refreshStart, showGameScreen, showStartScreen } from "../ui/screens.js";
import { setStatus } from "../ui/status.js";

function startGame() {
  const e = engines[state.engineKind];
  if (!e || !e.ready) return;
  state.mode = "pve";
  state.playingKind = state.engineKind;
  const saved = load(GAME_KEY);
  if (saved && game.load_pgn(saved.pgn)) {
    stopSearch();
    closeOver();
    state.overDone = false;
    state.playerColor = saved.playerColor;
    state.flipped = false;
    state.selected = null;
    state.targets = [];
    const h = game.history({ verbose: true });
    state.lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
    resetReadout();
    showGameScreen();
    if (e.dirty) applyOptions(e);
    render();
    maybeEngineMove();
  } else {
    startFresh();
  }
}

function startFresh() {
  const e = engines[state.engineKind];
  if (!e || !e.ready) return;
  state.mode = "pve";
  state.playingKind = state.engineKind;
  state.playerColor = state.chosenColor;
  showGameScreen();
  if (e.dirty) applyOptions(e);
  newGame();
}

export function newGame() {
  state.premoves = [];
  leaveFree();
  stopSearch();
  hidePromo();
  closeOver();
  state.overDone = false;
  game.reset();
  state.flipped = false;
  state.selected = null;
  state.targets = [];
  state.lastMove = null;
  resetReadout();
  activeEngines().forEach((e) => {
    send(e, "ucinewgame");
    send(e, "isready");
  });
  render();
  maybeEngineMove();
}

function undo() {
  state.premoves = [];
  stopSearch();
  hidePromo();
  closeOver();
  state.overDone = false;
  game.undo();
  if (game.turn() !== state.playerColor && game.history().length) game.undo();
  const h = game.history({ verbose: true });
  state.lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  state.selected = null;
  state.targets = [];
  render();
  maybeEngineMove();
}

function pauseGame() {
  state.paused = true;
  state.premoves = [];
  $("gameScreen").inert = true;
  if (state.mode === "eve") {
    stopSearch();
    setStatus("Paused.");
  }
  $("pauseScreen").hidden = false;
  $("resumeBtn").focus();
}

export function resumeGame() {
  if (!state.paused) return;
  if (state.mode === "eve" ? !eveReady() : !curReady()) return;
  state.paused = false;
  $("pauseScreen").hidden = true;
  $("gameScreen").inert = false;
  refreshStart();
  refreshEveStart();
  render();
  maybeEngineMove();
}

function pauseToMenu() {
  state.paused = false;
  $("pauseScreen").hidden = true;
  showStartScreen();
}

function endGame() {
  stopSearch();
  game.reset();
  state.selected = null;
  state.targets = [];
  state.lastMove = null;
  store(state.mode === "eve" ? EVE_KEY : GAME_KEY, null);
  showStartScreen();
}

export function initGameControls() {
  $("startBtn").onclick = () => (state.paused ? resumeGame() : startGame());

  $("freshBtn").onclick = startFresh;

  $("homeBtn").onclick = endGame;

  $("pauseBtn").onclick = pauseGame;

  $("resumeBtn").onclick = resumeGame;

  $("menuBtn").onclick = pauseToMenu;

  $("undoBtn").onclick = undo;

  $("flipBtn").onclick = () => {
    state.flipped = !state.flipped;
    render();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.paused && !$("settingsDialog").open) resumeGame();
  });
}
