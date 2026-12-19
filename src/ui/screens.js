import { hidePromo } from "../board/promotion.js";
import { GAME_KEY } from "../config.js";
import { $ } from "../dom.js";
import { engineName } from "../engine/manager.js";
import { stopSearch } from "../engine/search.js";
import { refreshEveStart } from "../game/eve.js";
import { leaveFree } from "../game/freeplay.js";
import { syncReview } from "../review/index.js";
import { engines, state } from "../state.js";
import { load } from "../storage.js";
import { closeOver } from "./gameover.js";
import { setPane } from "./menu.js";

export function refreshStart() {
  const e = engines[state.engineKind];
  const ready = !!(e && e.ready);
  $("startBtn").disabled = !ready;
  if (!ready) {
    $("startBtn").textContent = e && e.failed ? "Engine unavailable" : "Loading engine…";
    $("freshBtn").hidden = true;
    return;
  }
  const resumable = (state.paused && state.mode === "pve") || !!load(GAME_KEY);
  $("startBtn").textContent = resumable ? "Resume game" : "Start game";
  $("freshBtn").hidden = !resumable;
  $("startMsg").textContent = "";
}

export function showGameScreen() {
  $("deskTitle").textContent = state.mode === "eve" ? "Engine vs Engine" : "Play " + engineName();
  $("undoBtn").hidden = state.mode === "eve";
  state.paused = false;
  $("startScreen").classList.remove("paused");
  $("startScreen").hidden = true;
  $("gameScreen").inert = false;
  $("gameScreen").hidden = false;
  window.scrollTo(0, 0);
}

export function showStartScreen() {
  state.premoves = [];
  leaveFree();
  stopSearch();
  hidePromo();
  closeOver();
  state.paused = false;
  $("startScreen").classList.remove("paused");
  $("gameScreen").inert = false;
  $("gameScreen").hidden = true;
  $("startScreen").hidden = false;
  state.mode = "pve";
  setPane("main");
  refreshStart();
  refreshEveStart();
  syncReview();
  window.scrollTo(0, 0);
}

export async function loadVersion() {
  try {
    const res = await fetch("version.json", { cache: "no-store" });
    const v = (await res.json()).version;
    if (!v) return;
    $("appVersion").textContent = "Version " + v;
    $("startVersion").textContent = "v" + v;
  } catch {}
}
