import { COACH, COACH_LINES } from "../data/coach-lines.js";
import { $, el } from "../dom.js";

const recent = {};

export function pick(group, sub) {
  const groupObj = COACH_LINES[group] || {};
  const arr = groupObj[sub] || groupObj.any || [];
  if (!arr.length) return { text: "", src: "" };
  const useSub = groupObj[sub] ? sub : "any";
  const k = group + "." + useSub;
  const used = recent[k] || (recent[k] = []);
  let free = arr.map((_, i) => i).filter((i) => !used.includes(i));
  if (!free.length) {
    used.length = 0;
    free = arr.map((_, i) => i);
  }
  const i = free[Math.floor(Math.random() * free.length)];
  used.push(i);
  return {
    text: arr[i],
    src: COACH.audioFolder + group + "/" + useSub + "-" + (i + 1) + "." + COACH.audioExt,
  };
}

let audioEl = null;

let speakToken = 0;

export function voiceEnabled() {
  const t = $("coachVoiceToggle");
  return !t || t.checked;
}

export function stopVoice() {
  speakToken++;
  if (audioEl) {
    try {
      audioEl.pause();
    } catch {}
    audioEl = null;
  }
  try {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  } catch {}
}

function speakTTS(text, token, next) {
  if (
    !COACH.browserTTS ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    next();
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.rate = COACH.ttsRate || 1;
  u.pitch = COACH.ttsPitch || 1;
  if (COACH.ttsVoice) {
    const v = window.speechSynthesis.getVoices().find((x) => x.name.indexOf(COACH.ttsVoice) >= 0);
    if (v) u.voice = v;
  }
  u.onend = next;
  u.onerror = next;
  window.speechSynthesis.speak(u);
}

function playOne(item, token, next) {
  let handled = false;
  const fallback = () => {
    if (handled) return;
    handled = true;
    if (token === speakToken) speakTTS(item.text, token, next);
  };
  if (!item.src) {
    fallback();
    return;
  }
  const a = new Audio(item.src);
  audioEl = a;
  a.onended = () => {
    handled = true;
    next();
  };
  a.onerror = fallback;
  const p = a.play();
  if (p && p.catch)
    p.catch((e) => {
      if (e && e.name === "NotAllowedError") handled = true;
      else fallback();
    });
}

export function speak(items) {
  stopVoice();
  if (!voiceEnabled()) return;
  const token = speakToken;
  const queue = items.filter((x) => x && x.text);
  const next = () => {
    if (token !== speakToken || !queue.length) return;
    const item = queue.shift();
    playOne(item, token, next);
  };
  next();
}

const DEFAULT_AVATAR =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#3a3733"/><circle cx="50" cy="42" r="20" fill="#edd6b0"/><circle cx="43" cy="40" r="3" fill="#1b1410"/><circle cx="57" cy="40" r="3" fill="#1b1410"/><path d="M42 50q8 7 16 0" fill="none" stroke="#1b1410" stroke-width="3" stroke-linecap="round"/><path d="M22 92q4-24 28-24t28 24z" fill="#9cc25b"/></svg>'
  );

export function avatar(cls) {
  const img = el("img", cls);
  img.alt = "";
  img.src = COACH.avatar;
  img.onerror = () => {
    img.onerror = null;
    img.src = DEFAULT_AVATAR;
  };
  return img;
}
