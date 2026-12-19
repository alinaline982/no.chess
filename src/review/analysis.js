import { ENGINES } from "../config.js";
import { OPENINGS } from "../data/openings.js";
import { $ } from "../dom.js";
import { pick } from "./coach.js";
import { analyzeGame, buildReview, collectLines, parseInfoLine } from "./core.js";
import { S, onAnalysisUpdate } from "./panel.js";
import { refreshOver } from "./popup.js";
import { game, state } from "../state.js";

const MOVETIME = 400;

export const A = {
  status: "idle",
  key: "",
  data: null,
  done: 0,
  total: 0,
  worker: null,
  token: 0,
  summary: null,
  spoken: false,
};

export function eligible() {
  return (
    typeof game !== "undefined" &&
    !$("gameScreen").hidden &&
    !state.freeMode &&
    state.mode === "pve" &&
    game.game_over() &&
    game.history().length >= 2
  );
}

export function gameKey() {
  const moves = game.history({ verbose: true });
  const startFen = (game.header() || {}).FEN || "";
  return startFen + "|" + moves.map((m) => m.from + m.to + (m.promotion || "")).join(",");
}

function killWorker() {
  if (A.worker) {
    try {
      A.worker.terminate();
    } catch {}
    A.worker = null;
  }
}

function createEngine() {
  return new Promise((resolve, reject) => {
    let w;
    try {
      w = new Worker(ENGINES.stockfish.path);
    } catch (e) {
      reject(e);
      return;
    }
    A.worker = w;
    let handler = null;
    const send = (c) => w.postMessage(c);
    w.onmessage = (ev) => handler && handler(String(ev.data));
    w.onerror = () => {
      reject(new Error("engine failed"));
      if (handler) handler("__error__");
    };
    const cores = navigator.hardwareConcurrency || 2;
    const threads = window.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
    handler = (line) => {
      if (line === "uciok") {
        send("setoption name Threads value " + threads);
        send("setoption name Hash value 64");
        send("setoption name MultiPV value 2");
        send("isready");
      } else if (line === "readyok") {
        handler = null;
        resolve({
          search(fen, o) {
            return new Promise((res, rej) => {
              const turn = fen.split(" ")[1];
              const best = {};
              handler = (l) => {
                if (l === "__error__") return rej(new Error("engine failed"));
                if (l.startsWith("bestmove")) {
                  handler = null;
                  res(collectLines(best, l.split(" ")[1], turn));
                  return;
                }
                const info = parseInfoLine(l, turn);
                if (info && (!best[info.k] || info.depth >= best[info.k].depth))
                  best[info.k] = info;
              };
              send("position fen " + fen);
              send("go movetime " + o.movetime);
            });
          },
        });
      }
    };
    send("uci");
  });
}

function notify() {
  refreshOver();
  if (S.active) onAnalysisUpdate();
}

export function startAnalysis() {
  const key = gameKey();
  if (A.key === key && (A.status === "running" || A.status === "done")) return;
  cancelAnalysis(false);
  const token = ++A.token;
  A.key = key;
  A.status = "running";
  A.data = null;
  A.done = 0;
  A.total = 0;
  A.summary = null;
  A.spoken = false;
  const moves = game.history({ verbose: true });
  const startFen = (game.header() || {}).FEN || null;
  const color = state.playerColor;
  (async () => {
    try {
      const engine = await createEngine();
      if (token !== A.token) return;
      const analysis = await analyzeGame({
        Chess,
        startFen,
        moves,
        engine,
        movetime: MOVETIME,
        onProgress: (d, t) => {
          if (token !== A.token) return;
          A.done = d;
          A.total = t;
          notify();
        },
        isCancelled: () => token !== A.token,
      });
      if (token !== A.token) return;
      A.data = buildReview({ Chess, moves, analysis, playerColor: color, openings: OPENINGS });
      A.status = "done";
    } catch (e) {
      if (token !== A.token) return;
      A.status = "failed";
    }
    killWorker();
    notify();
  })();
  notify();
}

export function cancelAnalysis(tell) {
  A.token++;
  killWorker();
  A.status = "idle";
  A.key = "";
  A.data = null;
  A.summary = null;
  A.spoken = false;
  if (tell) notify();
}

export function summaryLines(data) {
  const acc = data.accuracy[data.playerColor] || 0;
  const bucket =
    acc >= 90
      ? "elite"
      : acc >= 80
        ? "great"
        : acc >= 70
          ? "good"
          : acc >= 60
            ? "okay"
            : acc >= 45
              ? "rough"
              : "tough";
  let res = "draw";
  if (game.in_checkmate()) res = game.turn() === data.playerColor ? "loss" : "win";
  return [pick("summary", bucket), pick("result", res)];
}
