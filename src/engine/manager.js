import { ENGINES } from "../config.js";
import { $ } from "../dom.js";
import { parseInfo } from "./readout.js";
import { maybeEngineMove, onBestMove } from "./search.js";
import { refreshEveStart } from "../game/eve.js";
import { engines, eve, game, state } from "../state.js";
import { refreshStart } from "../ui/screens.js";
import { setStatus, updateStatus } from "../ui/status.js";

export function engineName() {
  return ENGINES[state.playingKind].name;
}

export function eveLabel(color) {
  return (color === "w" ? "White" : "Black") + " (" + ENGINES[state.eveSel[color]].name + ")";
}

export function sideName(color) {
  if (state.mode === "eve") return ENGINES[state.eveSel[color]].name;
  return color === state.playerColor ? "You" : engineName();
}

export function thinkTime() {
  return state.mode === "eve" ? $("eveTime").value : $("timeSel").value;
}

export function eveReady() {
  return !!(eve.w && eve.w.ready && eve.b && eve.b.ready);
}

export function activeEngines() {
  const list = state.mode === "eve" ? [eve.w, eve.b] : [curEngine()];
  return list.filter(Boolean);
}

export function clampThreads() {
  const el = $("threadsIn");
  const n = parseInt(el.value, 10) || 1;
  el.value = String(Math.min(Math.max(1, n), parseInt(el.max, 10) || 1));
  return el.value;
}

export function curEngine() {
  return state.mode === "eve" ? eve[game.turn()] : engines[state.playingKind];
}

export function curReady() {
  if (state.mode === "eve") return eveReady();
  const e = curEngine();
  return !!(e && e.ready);
}

export async function preload(out) {
  const wasm = ENGINES.stockfish.path.replace(/\.js$/, ".wasm");
  const show =
    out ||
    ((text) => {
      if (state.engineKind === "stockfish") $("startMsg").textContent = text;
    });
  try {
    const res = await fetch(wasm);
    if (!res.ok || !res.body) return;
    const reader = res.body.getReader();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      show("Downloading engine: " + Math.round(bytes / 1e6) + " of about 99 MB");
    }
    show("Starting engine…");
  } catch {}
}

export async function addEngine(kind) {
  if (engines[kind]) return;
  const e = { kind, worker: null, ready: false, failed: false, ignoreBest: 0, dirty: false };
  engines[kind] = e;
  if (kind === "stockfish") await preload();
  spawn(e);
}

export function spawn(e) {
  let w;
  try {
    w = new Worker(ENGINES[e.kind].path);
  } catch (err) {
    engineFail(e, "Could not start the engine. Check the engine paths in app.js.");
    return;
  }
  e.worker = w;
  w.onmessage = (ev) => {
    if (e.worker === w) onEngine(e, String(ev.data));
  };
  w.onerror = () => engineFail(e, "Engine failed to load. Check the engine folder.");
  send(e, "uci");
}

function engineFail(e, msg) {
  e.failed = true;
  if (e.side) {
    $("eveMsg").textContent = msg;
    refreshEveStart();
    return;
  }
  if (e.kind === state.engineKind) $("startMsg").textContent = msg;
  refreshStart();
  if (e.kind === state.playingKind) setStatus(msg);
}

export function send(e, cmd) {
  if (e && e.worker) e.worker.postMessage(cmd);
}

function onEngine(e, line) {
  if (line === "uciok") {
    applyOptions(e);
    send(e, "isready");
  } else if (line === "readyok") {
    if (!e.ready) {
      e.ready = true;
      refreshStart();
      refreshEveStart();
      updateStatus();
      maybeEngineMove();
    }
  } else if (line.startsWith("info") && line.includes(" score ")) {
    if (e === curEngine()) parseInfo(line);
  } else if (line.startsWith("bestmove")) {
    onBestMove(e, line);
  }
}

export function applyOptions(e) {
  const skill = e.side ? $(e.side === "w" ? "eveSkillW" : "eveSkillB").value : $("skillIn").value;
  if (e.kind === "stockfish") {
    const isolated = window.crossOriginIsolated === true;
    let threads = isolated ? parseInt(clampThreads(), 10) : 1;
    if (e.side && state.eveSel.w === "stockfish" && state.eveSel.b === "stockfish") {
      threads = Math.max(1, Math.floor(threads / 2));
    }
    send(e, "setoption name Threads value " + threads);
    send(e, "setoption name Hash value " + $("hashSel").value);
    send(e, "setoption name UCI_LimitStrength value false");
    send(e, "setoption name Skill Level value " + skill);
    send(e, "setoption name MultiPV value 1");
  } else {
    send(e, "setoption name Skill Level value " + skill);
  }
  e.dirty = false;
}

export function markOptionsDirty() {
  Object.values(engines).forEach((e) => (e.dirty = true));
  [eve.w, eve.b].forEach((e) => e && (e.dirty = true));
}
