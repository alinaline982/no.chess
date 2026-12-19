import { EVE_KEY, GAME_KEY, SETTINGS_KEY, SETTING_IDS } from "./config.js";
import { $ } from "./dom.js";
import { game, state } from "./state.js";

export function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function saveSettings() {
  const data = {
    color: state.chosenColor,
    engine: state.engineKind,
    sounds: $("soundToggle").checked,
    premove: $("premoveToggle").checked,
    autoReview: $("autoReviewToggle").checked,
    coachVoice: $("coachVoiceToggle").checked,
    eveW: state.eveSel.w,
    eveB: state.eveSel.b,
  };
  SETTING_IDS.forEach((id) => {
    if (!$(id).disabled) data[id] = $(id).value;
  });
  store(SETTINGS_KEY, { ...load(SETTINGS_KEY), ...data });
}

export function saveGame() {
  const live = game.history().length && !game.game_over();
  if (state.mode === "eve")
    store(EVE_KEY, live ? { pgn: game.pgn(), kinds: [state.eveSel.w, state.eveSel.b] } : null);
  else store(GAME_KEY, live ? { pgn: game.pgn(), playerColor: state.playerColor } : null);
}
