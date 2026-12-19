import { $ } from "../dom.js";
import { addEngine } from "../engine/manager.js";
import { disposeEve, prepareEve, refreshEveStart } from "../game/eve.js";
import { state } from "../state.js";
import { saveSettings } from "../storage.js";
import { refreshStart } from "./screens.js";

const tiles = Array.from(document.querySelectorAll(".tile"));

export function pickColor(color) {
  state.chosenColor = color;
  tiles.forEach((t) => t.setAttribute("aria-checked", String(t.dataset.color === color)));
  saveSettings();
}

const cardEl = $("startCard");

const cardView = $("cardView");

export function fitPane() {
  const p = cardEl.dataset.pane === "eve" ? $("paneEve") : $("paneMain");
  if (p.offsetHeight) cardView.style.height = p.offsetHeight + "px";
}

export function setPane(pane, focusNav) {
  cardEl.dataset.pane = pane;
  $("paneMain").inert = pane !== "main";
  $("paneEve").inert = pane !== "eve";
  fitPane();
  if (pane === "eve") prepareEve();
  else if (!(state.mode === "eve" && !$("gameScreen").hidden)) disposeEve();
  refreshEveStart();
  if (focusNav) (pane === "eve" ? $("toMain") : $("toEve")).focus({ preventScroll: true });
  cardView.scrollLeft = 0;
}

export function initMenu() {
  tiles.forEach((t) => {
    t.onclick = () => pickColor(t.dataset.color);
    t.onkeydown = (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const next = state.chosenColor === "w" ? "b" : "w";
        pickColor(next);
        tiles.find((x) => x.dataset.color === next).focus();
      }
    };
  });

  $("engineSel").onchange = () => {
    state.engineKind = $("engineSel").value;
    $("startMsg").textContent = "";
    addEngine(state.engineKind);
    refreshStart();
    saveSettings();
  };

  $("toEve").onclick = () => setPane("eve", true);

  $("toMain").onclick = () => setPane("main", true);

  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(fitPane);
    ro.observe($("paneMain"));
    ro.observe($("paneEve"));
  }
}
