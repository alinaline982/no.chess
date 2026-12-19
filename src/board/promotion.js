import { pieceImg } from "./render.js";
import { NAMES } from "../config.js";
import { $ } from "../dom.js";
import { makeMove } from "../game/moves.js";
import { state } from "../state.js";

export function showPromo(from, to, animate) {
  const box = $("promo");
  box.innerHTML = "";
  ["q", "r", "b", "n"].forEach((t) => {
    const btn = document.createElement("button");
    const p = document.createElement("span");
    p.className = "piece";
    p.appendChild(pieceImg(state.playerColor, t));
    btn.appendChild(p);
    btn.setAttribute("aria-label", "Promote to " + NAMES[t]);
    btn.onclick = () => {
      hidePromo();
      makeMove(from, to, t, animate);
    };
    box.appendChild(btn);
  });
  box.classList.remove("hidden");
  box.firstChild.focus();
}

export function hidePromo() {
  $("promo").classList.add("hidden");
}
