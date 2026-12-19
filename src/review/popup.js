import { $, el } from "../dom.js";
import { A, eligible, summaryLines } from "./analysis.js";
import { avatar, pick, speak } from "./coach.js";
import { META, icon } from "./icons.js";
import { S } from "./panel.js";
import { toggleVoice, updateVoiceButtons } from "./voice-ui.js";

const TOP_ORDER = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

let overBlock = null;

export const OB = {};

export function buildOverBlock() {
  const body = document.querySelector("#overDialog .over-body");
  const actions = body && body.querySelector(".over-actions");
  if (!actions) return;
  overBlock = el("div", "rv-over");
  overBlock.hidden = true;
  const coach = el("div", "rv-over-coach");
  OB.bubble = el("div", "rv-bubble");
  OB.bubble.setAttribute("aria-live", "polite");
  coach.append(avatar("rv-avatar"), OB.bubble);
  OB.prog = el("div", "rv-progress thin");
  OB.fill = el("span");
  OB.prog.appendChild(OB.fill);
  OB.stats = el("div", "rv-over-stats");
  overBlock.append(coach, OB.prog, OB.stats);
  actions.before(overBlock);

  OB.voice = el("button", "icon-btn rv-over-voice");
  OB.voice.type = "button";
  OB.voice.onclick = toggleVoice;
  body.appendChild(OB.voice);
  updateVoiceButtons();
}

export function refreshOver() {
  if (!overBlock) return;
  const auto = $("autoReviewToggle") ? $("autoReviewToggle").checked : true;
  const show = eligible() && auto && (A.status === "running" || A.status === "done");
  overBlock.hidden = !show;
  OB.voice.hidden = !show;
  document.querySelector("#overDialog .over-actions").classList.toggle("has-review", eligible());
  if (!show) return;

  if (A.status === "running") {
    if (!OB.waiting) {
      OB.waiting = pick("analyzing", "any");
      OB.bubble.textContent = OB.waiting.text;
    }
    OB.prog.hidden = false;
    OB.fill.style.width = (A.total ? Math.round((A.done / A.total) * 100) : 0) + "%";
    OB.stats.hidden = true;
    return;
  }

  OB.waiting = null;
  OB.prog.hidden = true;
  if (!A.summary) A.summary = summaryLines(A.data);
  OB.bubble.textContent = A.summary.map((l) => l.text).join(" ");
  OB.stats.innerHTML = "";
  const counts = A.data.counts[A.data.playerColor];
  const top = TOP_ORDER.filter((k) => counts[k] > 0).slice(0, 3);
  top.forEach((k) => {
    const tile = el("div", "rv-stat");
    const row = el("div", "rv-stat-row");
    row.append(icon(k), el("b", "", String(counts[k])));
    const name = el("span", "rv-stat-name", META[k].name);
    name.style.color = META[k].color;
    tile.append(row, name);
    OB.stats.appendChild(tile);
  });
  OB.stats.hidden = !top.length;
  if (!A.spoken && $("overDialog").open && !S.active) {
    A.spoken = true;
    speak(A.summary);
  }
}
