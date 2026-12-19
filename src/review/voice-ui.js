import { $ } from "../dom.js";
import { voiceEnabled } from "./coach.js";
import { S } from "./panel.js";
import { OB } from "./popup.js";

const SPEAKER_ON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" fill="currentColor"/></svg>';

const SPEAKER_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.6 3l2.4-2.4-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4z" fill="currentColor"/></svg>';

export function updateVoiceButtons() {
  const on = voiceEnabled();
  [S.refs.vbtn, OB.voice].forEach((b) => {
    if (!b) return;
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "Coach voice on" : "Coach voice off";
    b.setAttribute("aria-label", b.title);
    b.innerHTML = on ? SPEAKER_ON : SPEAKER_OFF;
  });
}

export function toggleVoice() {
  const t = $("coachVoiceToggle");
  if (!t) return;
  t.checked = !t.checked;
  t.dispatchEvent(new Event("change"));
}
