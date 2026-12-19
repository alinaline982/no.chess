import { render } from "../board/render.js";
import { SETTING_IDS } from "../config.js";
import { $, overDlg, settingsDlg } from "../dom.js";
import { clampThreads, markOptionsDirty } from "../engine/manager.js";
import { syncReview } from "../review/index.js";
import { state } from "../state.js";
import { saveSettings } from "../storage.js";

function openSettings() {
  const inEve = $("gameScreen").hidden
    ? $("startCard").dataset.pane === "eve"
    : state.mode === "eve";
  $("settingsBlock").dataset.mode = inEve ? "eve" : "pve";
  $("settingsBlock").dataset.engine = inEve
    ? state.eveSel.w === "stockfish" || state.eveSel.b === "stockfish"
      ? "stockfish"
      : "nova"
    : $("gameScreen").hidden
      ? state.engineKind
      : state.playingKind;
  const noEngineOptions = inEve && $("settingsBlock").dataset.engine === "nova";
  setSettingsTab(noEngineOptions ? "game" : "engine");
  settingsDlg.showModal();
}

function setSettingsTab(tab) {
  $("settingsBlock").dataset.tab = tab;
  [
    ["engine", "tabEngine"],
    ["game", "tabGame"],
  ].forEach(([name, id]) => {
    $(id).classList.toggle("on", name === tab);
    $(id).setAttribute("aria-selected", String(name === tab));
  });
}

export function initSettings() {
  $("tabEngine").onclick = () => setSettingsTab("engine");

  $("tabGame").onclick = () => setSettingsTab("game");

  $("gearStart").onclick = openSettings;

  $("gearGame").onclick = openSettings;

  $("gearEve").onclick = openSettings;

  $("settingsClose").onclick = () => settingsDlg.close();

  [settingsDlg, overDlg].forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  $("skillIn").oninput = () => {
    $("skillVal").textContent = $("skillIn").value;
  };

  $("soundToggle").onchange = saveSettings;

  $("premoveToggle").onchange = () => {
    if (!$("premoveToggle").checked) {
      state.selected = null;
      state.targets = [];
      state.premoves = [];
      if (!$("gameScreen").hidden && !state.freeMode) render();
    }
    saveSettings();
  };

  $("autoReviewToggle").onchange = () => {
    saveSettings();
    syncReview();
  };

  $("coachVoiceToggle").onchange = saveSettings;

  SETTING_IDS.forEach((id) => {
    $(id).onchange = () => {
      if (id === "threadsIn") clampThreads();
      if (id !== "timeSel" && id !== "eveTime") markOptionsDirty();
      saveSettings();
    };
  });
}
