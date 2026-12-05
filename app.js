const ENGINE_PATH = "engine/stockfish-19.js";

const game = new Chess();
let chosenColor = "w";
let playerColor = "w";
let flipped = false;
let selected = null;
let targets = [];
let lastMove = null;

let engine = null;
let engineReady = false;
let searching = false;
let optionsDirty = false;
let ignoreBest = 0;

const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const FILES = "abcdefgh";

const $ = (id) => document.getElementById(id);
const boardEl = $("board");
const SETTINGS_KEY = "chess-settings";
const GAME_KEY = "chess-game";
const SETTING_IDS = ["timeSel", "threadsIn", "hashSel", "skillIn"];

function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function saveSettings() {
  const data = { color: chosenColor };
  SETTING_IDS.forEach((id) => {
    if (!$(id).disabled) data[id] = $(id).value;
  });
  store(SETTINGS_KEY, { ...load(SETTINGS_KEY), ...data });
}

function saveGame() {
  store(GAME_KEY, game.history().length && !game.game_over() ? { pgn: game.pgn(), playerColor } : null);
}

function updateStartButtons() {
  if (!engineReady) return;
  const resumable = !!load(GAME_KEY);
  $("startBtn").textContent = resumable ? "Resume game" : "Start game";
  $("freshBtn").hidden = !resumable;
}

function pieceImg(color, type) {
  return '<img src="pieces/' + color + type + '.png" alt="" draggable="false">';
}

function clampThreads() {
  const el = $("threadsIn");
  const n = parseInt(el.value, 10) || 1;
  el.value = String(Math.min(Math.max(1, n), parseInt(el.max, 10) || 1));
  return el.value;
}

async function preload() {
  try {
    const res = await fetch(ENGINE_PATH.replace(/\.js$/, ".wasm"));
    if (!res.ok || !res.body) return;
    const reader = res.body.getReader();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      $("startMsg").textContent = "Downloading engine: " + Math.round(bytes / 1e6) + " of about 99 MB";
    }
    $("startMsg").textContent = "Starting engine…";
  } catch {
  }
}

async function startEngine() {
  await preload();
  try {
    engine = new Worker(ENGINE_PATH);
  } catch (err) {
    engineFail("Could not start the engine. Check ENGINE_PATH in app.js.");
    return;
  }
  engine.onmessage = (e) => onEngine(String(e.data));
  engine.onerror = () =>
    engineFail("Engine failed to load. Check ENGINE_PATH in app.js and the engine folder.");
  send("uci");
}

function engineFail(msg) {
  $("startMsg").textContent = msg;
  $("startBtn").textContent = "Engine unavailable";
  setStatus(msg);
}

function send(cmd) {
  if (engine) engine.postMessage(cmd);
}

function onEngine(line) {
  if (line === "uciok") {
    applyOptions();
    send("isready");
  } else if (line === "readyok") {
    if (!engineReady) {
      engineReady = true;
      $("startBtn").disabled = false;
      updateStartButtons();
      $("startMsg").textContent = "";
      updateStatus();
      maybeEngineMove();
    }
  } else if (line.startsWith("info") && line.includes(" score ")) {
    parseInfo(line);
  } else if (line.startsWith("bestmove")) {
    onBestMove(line);
  }
}

function applyOptions() {
  const isolated = window.crossOriginIsolated === true;
  const threads = isolated ? clampThreads() : 1;
  send("setoption name Threads value " + threads);
  send("setoption name Hash value " + $("hashSel").value);
  send("setoption name UCI_LimitStrength value false");
  send("setoption name Skill Level value " + $("skillIn").value);
  send("setoption name MultiPV value 1");
  optionsDirty = false;
}

function parseInfo(line) {
  const depth = (line.match(/ depth (\d+)/) || [])[1];
  const cp = line.match(/ score cp (-?\d+)/);
  const mate = line.match(/ score mate (-?\d+)/);
  if (!depth) return;
  const flip = game.turn() === "w" ? 1 : -1;
  $("depthVal").textContent = depth;

  if (cp) {
    const centipawns = parseInt(cp[1], 10) * flip;
    const v = centipawns / 100;
    $("evalVal").textContent = (v > 0 ? "+" : "") + v.toFixed(2);
    setEvalBar(100 / (1 + Math.exp(-centipawns / 250)));
  } else if (mate) {
    const m = parseInt(mate[1], 10) * flip;
    $("evalVal").textContent = (m > 0 ? "+M" : "-M") + Math.abs(m);
    setEvalBar(m > 0 ? 100 : 0);
  }
}

function setEvalBar(whitePercent) {
  $("evalFill").style.height = Math.max(2, Math.min(98, whitePercent)) + "%";
}

function resetReadout() {
  $("depthVal").textContent = "–";
  $("evalVal").textContent = "–";
  setEvalBar(50);
}

function startThink() {
  const t = $("think");
  t.style.setProperty("--t", $("timeSel").value + "ms");
  t.classList.remove("on");
  void t.offsetWidth;
  t.classList.add("on");
}

function stopThink() {
  $("think").classList.remove("on");
}

function maybeEngineMove() {
  if (!engineReady || searching || game.game_over()) return;
  if ($("gameScreen").hidden) return;
  if (game.turn() === playerColor) return;
  searching = true;
  updateStatus();
  startThink();
  if (optionsDirty) applyOptions();
  send("position fen " + game.fen());
  send("go movetime " + $("timeSel").value);
}

function stopSearch() {
  if (searching) {
    send("stop");
    ignoreBest++;
    searching = false;
    stopThink();
  }
}

function onBestMove(line) {
  if (ignoreBest > 0) {
    ignoreBest--;
    return;
  }
  searching = false;
  stopThink();
  const uci = line.split(" ")[1];
  if (!uci || uci === "(none)") {
    updateStatus();
    return;
  }
  const m = game.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4] || undefined,
  });
  if (m) lastMove = { from: m.from, to: m.to };
  selected = null;
  targets = [];
  render();
}

function orientation() {
  return (playerColor === "w") !== flipped ? "w" : "b";
}

function render(focusSq) {
  const o = orientation();
  const grid = game.board();
  const inCheckSq = game.in_check() ? findKing(game.turn()) : null;
  const myTurn = !searching && !game.game_over() && game.turn() === playerColor;
  boardEl.innerHTML = "";

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const r = o === "w" ? row : 7 - row;
      const f = o === "w" ? col : 7 - col;
      const name = FILES[f] + (8 - r);
      const piece = grid[r][f];

      const sq = document.createElement("div");
      sq.className = "sq " + ((r + f) % 2 === 0 ? "light" : "dark");
      sq.dataset.sq = name;
      sq.setAttribute(
        "aria-label",
        name + (piece ? ", " + (piece.color === "w" ? "white " : "black ") + NAMES[piece.type] : ", empty")
      );

      if (lastMove && (name === lastMove.from || name === lastMove.to)) sq.classList.add("last");
      if (name === selected) sq.classList.add("sel");
      if (name === inCheckSq) sq.classList.add("check");
      if (targets.includes(name)) {
        sq.classList.add("target");
        if (piece) sq.classList.add("has-piece");
      }

      const playable = myTurn && ((piece && piece.color === playerColor) || targets.includes(name));
      if (playable) {
        sq.tabIndex = 0;
        sq.setAttribute("role", "button");
      }

      if (col === 0) sq.appendChild(coord("rank", String(8 - r)));
      if (row === 7) sq.appendChild(coord("file", FILES[f]));

      if (piece) {
        const p = document.createElement("span");
        p.className = "piece " + piece.color;
        p.innerHTML = pieceImg(piece.color, piece.type);
        sq.appendChild(p);
      }

      sq.addEventListener("click", () => onSquare(name, false));
      sq.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSquare(name, true);
        }
      });
      boardEl.appendChild(sq);
    }
  }

  const top = $("topTag");
  const bottom = $("bottomTag");
  top.textContent = o === playerColor ? "Stockfish" : "You";
  bottom.textContent = o === playerColor ? "You" : "Stockfish";
  top.dataset.side = o === "w" ? "b" : "w";
  bottom.dataset.side = o;
  $("evalBar").classList.toggle("flipped", o === "b");

  renderMoves();
  updateStatus();
  if (!$("gameScreen").hidden) saveGame();

  if (focusSq) {
    const el = boardEl.querySelector('[data-sq="' + focusSq + '"]');
    if (el) el.focus();
  }
}

function coord(kind, text) {
  const s = document.createElement("span");
  s.className = "coord " + kind;
  s.textContent = text;
  return s;
}

function findKing(color) {
  const grid = game.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (p && p.type === "k" && p.color === color) return FILES[f] + (8 - r);
    }
  }
  return null;
}

function renderMoves() {
  const hist = game.history();
  const el = $("moves");
  el.innerHTML = "";
  for (let i = 0; i < hist.length; i += 2) {
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = i / 2 + 1 + ".";
    const w = document.createElement("span");
    w.textContent = hist[i];
    const b = document.createElement("span");
    b.textContent = hist[i + 1] || "";
    if (i === hist.length - 1) w.classList.add("cur");
    if (i + 1 === hist.length - 1) b.classList.add("cur");
    el.append(n, w, b);
  }
  el.scrollTop = el.scrollHeight;
}

function onSquare(name, viaKeyboard) {
  if (!engineReady || searching || game.game_over()) return;
  if (game.turn() !== playerColor) return;
  hidePromo();

  if (selected && targets.includes(name)) {
    const moves = game.moves({ square: selected, verbose: true }).filter((m) => m.to === name);
    if (moves.some((m) => m.flags.includes("p"))) {
      showPromo(selected, name);
    } else {
      makeMove(selected, name);
    }
    return;
  }

  const piece = game.get(name);
  if (piece && piece.color === playerColor) {
    selected = name;
    targets = game.moves({ square: name, verbose: true }).map((m) => m.to);
  } else {
    selected = null;
    targets = [];
  }
  render(viaKeyboard ? name : null);
}

function makeMove(from, to, promotion) {
  const m = game.move({ from, to, promotion });
  if (!m) return;
  lastMove = { from: m.from, to: m.to };
  selected = null;
  targets = [];
  render();
  maybeEngineMove();
}

function showPromo(from, to) {
  const box = $("promo");
  box.innerHTML = "";
  ["q", "r", "b", "n"].forEach((t) => {
    const btn = document.createElement("button");
    btn.innerHTML = pieceImg(playerColor, t);
    btn.setAttribute("aria-label", "Promote to " + NAMES[t]);
    btn.onclick = () => {
      hidePromo();
      makeMove(from, to, t);
    };
    box.appendChild(btn);
  });
  box.classList.remove("hidden");
  box.firstChild.focus();
}

function hidePromo() {
  $("promo").classList.add("hidden");
}

function setStatus(t) {
  $("status").textContent = t;
}

function updateStatus() {
  if (!engineReady) return;
  if (game.in_checkmate()) {
    setStatus(game.turn() === playerColor ? "Checkmate. Stockfish wins." : "Checkmate. You win!");
  } else if (game.in_stalemate()) {
    setStatus("Draw by stalemate.");
  } else if (game.insufficient_material()) {
    setStatus("Draw by insufficient material.");
  } else if (game.in_threefold_repetition()) {
    setStatus("Draw by repetition.");
  } else if (game.in_draw()) {
    setStatus("Draw.");
  } else if (searching) {
    setStatus("Stockfish is thinking…");
  } else {
    setStatus(game.in_check() ? "Your move. You are in check." : "Your move.");
  }
}

function showGameScreen() {
  $("gameSlot").appendChild($("settingsBlock"));
  $("startScreen").hidden = true;
  $("gameScreen").hidden = false;
  window.scrollTo(0, 0);
}

function showStartScreen() {
  stopSearch();
  hidePromo();
  $("otherSettings").appendChild($("settingsBlock"));
  $("gameScreen").hidden = true;
  $("startScreen").hidden = false;
  updateStartButtons();
  window.scrollTo(0, 0);
}

function startGame() {
  if (!engineReady) return;
  const saved = load(GAME_KEY);
  if (saved && game.load_pgn(saved.pgn)) {
    stopSearch();
    playerColor = saved.playerColor;
    flipped = false;
    selected = null;
    targets = [];
    const h = game.history({ verbose: true });
    lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
    resetReadout();
    showGameScreen();
    if (optionsDirty) applyOptions();
    render();
    maybeEngineMove();
  } else {
    startFresh();
  }
}

function startFresh() {
  if (!engineReady) return;
  playerColor = chosenColor;
  showGameScreen();
  if (optionsDirty) applyOptions();
  newGame();
}

function newGame() {
  stopSearch();
  hidePromo();
  game.reset();
  flipped = false;
  selected = null;
  targets = [];
  lastMove = null;
  resetReadout();
  send("ucinewgame");
  send("isready");
  render();
  maybeEngineMove();
}

function undo() {
  stopSearch();
  hidePromo();
  game.undo();
  if (game.turn() !== playerColor && game.history().length) game.undo();
  const h = game.history({ verbose: true });
  lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  selected = null;
  targets = [];
  render();
  maybeEngineMove();
}

$("startBtn").onclick = startGame;
$("freshBtn").onclick = startFresh;
$("newBtn").onclick = newGame;
$("undoBtn").onclick = undo;
$("menuBtn").onclick = showStartScreen;
$("flipBtn").onclick = () => {
  flipped = !flipped;
  render();
};

const tiles = Array.from(document.querySelectorAll(".tile"));
function pickColor(color) {
  chosenColor = color;
  tiles.forEach((t) => t.setAttribute("aria-checked", String(t.dataset.color === color)));
  saveSettings();
}
tiles.forEach((t) => {
  t.onclick = () => pickColor(t.dataset.color);
  t.onkeydown = (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const next = chosenColor === "w" ? "b" : "w";
      pickColor(next);
      tiles.find((x) => x.dataset.color === next).focus();
    }
  };
});

$("skillIn").oninput = () => {
  $("skillVal").textContent = $("skillIn").value;
};
SETTING_IDS.forEach((id) => {
  $(id).onchange = () => {
    if (id === "threadsIn") clampThreads();
    if (id !== "timeSel") optionsDirty = true;
    saveSettings();
  };
});

(function init() {
  const cores = navigator.hardwareConcurrency || 2;
  const isolated = window.crossOriginIsolated === true;
  const ti = $("threadsIn");
  ti.max = String(Math.max(1, cores));
  if (isolated) {
    ti.value = String(Math.max(1, Math.min(cores - 1, 32)));
    $("threadsNote").textContent = "(your device has " + cores + " cores)";
  } else {
    ti.value = "1";
    ti.disabled = true;
    $("threadsNote").textContent = "(multithreading is off: reload once)";
  }

  const saved = load(SETTINGS_KEY) || {};
  SETTING_IDS.forEach((id) => {
    if (saved[id] !== undefined && !$(id).disabled) $(id).value = saved[id];
  });
  clampThreads();
  $("skillVal").textContent = $("skillIn").value;
  if (saved.color === "b" || saved.color === "w") pickColor(saved.color);

  render();
  startEngine();
})();