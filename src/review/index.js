import { $, el } from "../dom.js";
import { A, cancelAnalysis, eligible, gameKey, startAnalysis } from "./analysis.js";
import { stopVoice } from "./coach.js";
import { GLYPHS } from "./icons.js";
import { S, drawBoard, open } from "./panel.js";
import { buildOverBlock, refreshOver } from "./popup.js";
import { updateVoiceButtons } from "./voice-ui.js";

let overBtn = null;

let deskBtn = null;

function makeButtons() {
  const actions = document.querySelector("#overDialog .over-actions");
  if (actions) {
    overBtn = el("button", "btn primary rv-open");
    overBtn.type = "button";
    overBtn.hidden = true;
    overBtn.innerHTML =
      '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2"/>' +
      GLYPHS.star.replace(/#fff/g, "currentColor") +
      "</svg><span>Game Review</span>";
    overBtn.onclick = open;
    actions.prepend(overBtn);
  }
  const result = $("resultBtn");
  if (result) {
    deskBtn = el("button", "btn raise wide", "Game review");
    deskBtn.type = "button";
    deskBtn.hidden = true;
    deskBtn.onclick = open;
    result.after(deskBtn);
  }
  buildOverBlock();

  const dlg = $("overDialog");
  if (dlg && window.MutationObserver) {
    let wasOpen = dlg.open;
    new MutationObserver(() => {
      if (dlg.open === wasOpen) return;
      wasOpen = dlg.open;
      if (dlg.open) refreshOver();
      else if (!S.active) stopVoice();
    }).observe(dlg, { attributes: true, attributeFilter: ["open"] });
  }
  const vt = $("coachVoiceToggle");
  if (vt)
    vt.addEventListener("change", () => {
      if (!vt.checked) stopVoice();
      updateVoiceButtons();
    });
}

function sync() {
  const ok = eligible();
  if (overBtn) overBtn.hidden = !ok;
  if (deskBtn) deskBtn.hidden = !ok;
  if (!ok) {
    if (A.status !== "idle" && !S.active) cancelAnalysis(true);
    return;
  }
  const auto = $("autoReviewToggle") ? $("autoReviewToggle").checked : true;
  if (auto && (A.status === "idle" || A.key !== gameKey())) startAnalysis();
  refreshOver();
}

export function reviewActive() {
  return S.active;
}

export function drawReviewBoard() {
  drawBoard();
}

export function syncReview() {
  sync();
}

export function initReview() {
  makeButtons();
}
