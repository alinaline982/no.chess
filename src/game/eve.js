import { render } from "../board/render.js";
import { ENGINES, EVE_KEY } from "../config.js";
import { $ } from "../dom.js";
import { eveReady, markOptionsDirty, preload, spawn } from "../engine/manager.js";
import { resetReadout } from "../engine/readout.js";
import { maybeEngineMove, stopSearch } from "../engine/search.js";
import { newGame, resumeGame } from "./session.js";
import { eve, game, state } from "../state.js";
import { load, saveSettings } from "../storage.js";
import { closeOver } from "../ui/gameover.js";
import { showGameScreen } from "../ui/screens.js";

const otherKind = (k) => (k === "nova" ? "stockfish" : "nova");

export function syncEveUI() {
  const { w, b } = state.eveSel;
  $("whiteSel").value = w;
  $("blackSel").value = b;
  $("matchSel").value = w === b ? (w === "nova" ? "nova-nova" : "sf-sf") : "nova-sf";
  $("eveNameW").textContent = ENGINES[w].name;
  $("eveNameB").textContent = ENGINES[b].name;
  $("eveSkillValW").textContent = $("eveSkillW").value;
  $("eveSkillValB").textContent = $("eveSkillB").value;
}

function setEve(w, b) {
  state.eveSel = { w, b };
  syncEveUI();
  saveSettings();
  prepareEve();
}

export function swapEveSides() {
  state.eveSel = { w: state.eveSel.b, b: state.eveSel.w };
  const s = $("eveSkillW").value;
  $("eveSkillW").value = $("eveSkillB").value;
  $("eveSkillB").value = s;
  [eve.w, eve.b] = [eve.b, eve.w];
  if (eve.w) eve.w.side = "w";
  if (eve.b) eve.b.side = "b";
  markOptionsDirty();
  syncEveUI();
  saveSettings();
}

function disposeSide(side) {
  const e = eve[side];
  if (!e) return;
  e.disposed = true;
  if (e.worker) e.worker.terminate();
  eve[side] = null;
}

export function disposeEve() {
  disposeSide("w");
  disposeSide("b");
  state.searching = state.mode === "eve" ? false : state.searching;
  $("eveMsg").textContent = "";
}

export async function prepareEve() {
  ["w", "b"].forEach((side) => {
    if (eve[side] && eve[side].kind !== state.eveSel[side]) disposeSide(side);
    if (!eve[side]) {
      eve[side] = {
        kind: state.eveSel[side],
        side,
        worker: null,
        ready: false,
        failed: false,
        ignoreBest: 0,
        dirty: false,
        started: false,
        disposed: false,
      };
    }
  });
  refreshEveStart();
  const todo = [eve.w, eve.b].filter((e) => e && !e.started);
  todo.forEach((e) => (e.started = true));
  if (todo.some((e) => e.kind === "stockfish"))
    await preload((text) => ($("eveMsg").textContent = text));
  todo.forEach((e) => {
    if (!e.disposed) spawn(e);
  });
}

export function refreshEveStart() {
  const ready = eveReady();
  const lock = state.paused && state.mode === "eve";
  ["matchSel", "whiteSel", "blackSel"].forEach((id) => ($(id).disabled = lock));
  const btn = $("eveStartBtn");
  btn.disabled = !ready;
  if (!ready) {
    const failed = [eve.w, eve.b].some((e) => e && e.failed);
    btn.textContent = failed ? "Engine unavailable" : "Loading engines…";
    $("eveFreshBtn").hidden = true;
    return;
  }
  const saved = load(EVE_KEY);
  const sameSetup =
    !!saved &&
    saved.kinds &&
    saved.kinds[0] === state.eveSel.w &&
    saved.kinds[1] === state.eveSel.b;
  const resumable = lock || sameSetup;
  btn.textContent = resumable ? "Resume match" : "Start match";
  $("eveFreshBtn").hidden = !resumable;
  $("eveMsg").textContent = "";
}

function startEve(fresh) {
  if (!eveReady()) return;
  state.mode = "eve";
  state.playerColor = "w";
  const saved = fresh ? null : load(EVE_KEY);
  const ok =
    !!saved &&
    saved.kinds &&
    saved.kinds[0] === state.eveSel.w &&
    saved.kinds[1] === state.eveSel.b &&
    game.load_pgn(saved.pgn);
  showGameScreen();
  if (!ok) {
    newGame();
    return;
  }
  stopSearch();
  closeOver();
  state.overDone = false;
  state.flipped = false;
  state.selected = null;
  state.targets = [];
  const h = game.history({ verbose: true });
  state.lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  resetReadout();
  render();
  maybeEngineMove();
}

export function initEve() {
  $("eveStartBtn").onclick = () => (state.paused ? resumeGame() : startEve(false));

  $("eveFreshBtn").onclick = () => {
    if (state.paused) {
      state.paused = false;
      $("startScreen").classList.remove("paused");
      $("gameScreen").inert = false;
      refreshEveStart();
    }
    startEve(true);
  };

  $("whiteSel").onchange = () => setEve($("whiteSel").value, otherKind($("whiteSel").value));

  $("blackSel").onchange = () => setEve(otherKind($("blackSel").value), $("blackSel").value);

  $("matchSel").onchange = () => {
    const v = $("matchSel").value;
    if (v === "sf-sf") setEve("stockfish", "stockfish");
    else if (v === "nova-nova") setEve("nova", "nova");
    else if (state.eveSel.w === state.eveSel.b) setEve("nova", "stockfish");
  };

  $("eveSkillW").oninput = () => ($("eveSkillValW").textContent = $("eveSkillW").value);

  $("eveSkillB").oninput = () => ($("eveSkillValB").textContent = $("eveSkillB").value);
}
