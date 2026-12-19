import { initBoardInput } from "./board/input.js";
import { render } from "./board/render.js";
import { ENGINES, SETTINGS_KEY, SETTING_IDS } from "./config.js";
import { $ } from "./dom.js";
import { addEngine, clampThreads } from "./engine/manager.js";
import { initEve, syncEveUI } from "./game/eve.js";
import { initFreeplay } from "./game/freeplay.js";
import { initGameControls } from "./game/session.js";
import { initReview } from "./review/index.js";
import { state } from "./state.js";
import { load } from "./storage.js";
import { initGameOver } from "./ui/gameover.js";
import { fitPane, initMenu, pickColor } from "./ui/menu.js";
import { loadVersion } from "./ui/screens.js";
import { initSettings } from "./ui/settings.js";

function boot() {
  const cores = navigator.hardwareConcurrency || 2;
  const isolated = window.crossOriginIsolated === true;
  const ti = $("threadsIn");
  ti.max = String(Math.max(1, cores));
  if (isolated) {
    ti.value = String(Math.max(1, Math.min(cores - 1, 32)));
    $("threadsNote").textContent = "(your device has " + cores + " cores)";
  } else {
    ti.value = "1";
    ti.disabled = true;
    $("threadsNote").textContent = "(multithreading is off: reload once)";
  }

  loadVersion();

  const saved = load(SETTINGS_KEY) || {};
  if (typeof saved.sounds === "boolean") {
    $("soundToggle").checked = saved.sounds;
  }
  ["premove", "autoReview", "coachVoice"].forEach((k) => {
    if (typeof saved[k] === "boolean") $(k + "Toggle").checked = saved[k];
  });
  if (saved.engine === "ours") saved.engine = "nova";
  SETTING_IDS.forEach((id) => {
    if (saved[id] !== undefined && !$(id).disabled) $(id).value = saved[id];
  });
  clampThreads();
  $("skillVal").textContent = $("skillIn").value;
  if (saved.color === "b" || saved.color === "w") pickColor(saved.color);
  if (ENGINES[saved.engine]) {
    state.engineKind = saved.engine;
    $("engineSel").value = state.engineKind;
  }
  state.playingKind = state.engineKind;
  if (ENGINES[saved.eveW] && ENGINES[saved.eveB]) state.eveSel = { w: saved.eveW, b: saved.eveB };
  syncEveUI();
  fitPane();

  render();
  addEngine(state.engineKind);
}

initMenu();
initSettings();
initBoardInput();
initFreeplay();
initGameControls();
initGameOver();
initEve();
initReview();
boot();