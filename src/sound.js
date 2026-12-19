import { $ } from "./dom.js";

const sounds = {
  move: new Audio("sound/chess_moving.wav"),
  victory: new Audio("sound/victory.mp3"),
  defeat: new Audio("sound/lose.mp3"),
};

Object.values(sounds).forEach((sound) => {
  sound.preload = "auto";
});

export function playSound(name) {
  if (!$("soundToggle").checked) return;

  const sound = sounds[name];
  if (!sound) return;

  try {
    sound.currentTime = 0;
    const playback = sound.play();
    if (playback) playback.catch(() => {});
  } catch {}
}
