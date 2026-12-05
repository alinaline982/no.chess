const ENGINE_PATH = "engine/stockfish-19.js";

const game = new Chess();
let playerColor = "w";
let flipped = false;
let selected = null;
let targets = [];
let lastMove = null;

let engine = null;
let engineReady = false;
let searching = false;
let ignoreBest = 0;
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const FILES = "abcdefgh";

const $ = (id) => document.getElementById(id);
const boardEl = $("board");
function startEngine() {
  try {
    engine = new Worker(ENGINE_PATH);
  } catch (err) {
    setStatus("Could not start the engine. Check ENGINE_PATH in app.js.");
    return;
  }
  engine.onmessage = (e) => onEngine(String(e.data));
  engine.onerror = () =>
    setStatus("Engine failed to load. Check the file name in ENGINE_PATH (app.js) and the /engine folder.");
  send("uci");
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
  const threads = isolated ? Math.max(1, parseInt($("threadsIn").value, 10) || 1) : 1;
  send("setoption name Threads value " + threads);
  send("setoption name Hash value " + $("hashSel").value);
  send("setoption name UCI_LimitStrength value false");
  send("setoption name Skill Level value " + $("skillIn").value);
  send("setoption name MultiPV value 1");
}

function parseInfo(line) {
  const depth = (line.match(/ depth (\d+)/) || [])[1];
  const cp = line.match(/ score cp (-?\d+)/);
  const mate = line.match(/ score mate (-?\d+)/);
  if (!depth) return;
  const flip = game.turn() === "w" ? 1 : -1;
  let evalText = "";
  if (cp) {
    const v = (parseInt(cp[1], 10) * flip) / 100;
    evalText = (v > 0 ? "+" : "") + v.toFixed(2);
  } else if (mate) {
    const m = parseInt(mate[1], 10) * flip;
    evalText = (m > 0 ? "+M" : "-M") + Math.abs(m);
  }
  $("engineInfo").textContent = "Depth " + depth + (evalText ? " | Eval " + evalText : "");
}

function maybeEngineMove() {
  if (!engineReady || searching || game.game_over()) return;
  if (game.turn() === playerColor) return;
  searching = true;
  updateStatus();
  send("position fen " + game.fen());
  send("go movetime " + $("timeSel").value);
}

function stopSearch() {
  if (searching) {
    send("stop");
    ignoreBest++;
    searching = false;
  }
}

function onBestMove(line) {
  if (ignoreBest > 0) {
    ignoreBest--;
    return;
  }
  searching = false;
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

function render() {
  const o = orientation();
  const grid = game.board();
  const inCheckSq = game.in_check() ? findKing(game.turn()) : null;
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
      if (lastMove && (name === lastMove.from || name === lastMove.to)) sq.classList.add("last");
      if (name === selected) sq.classList.add("sel");
      if (name === inCheckSq) sq.classList.add("check");
      if (targets.includes(name)) {
        sq.classList.add("target");
        if (piece) sq.classList.add("has-piece");
      }

      if (col === 0) sq.appendChild(coord("rank", String(8 - r)));
      if (row === 7) sq.appendChild(coord("file", FILES[f]));

      if (piece) {
        const p = document.createElement("span");
        p.className = "piece " + piece.color;
        p.textContent = GLYPH[piece.type] + "\uFE0E";
        sq.appendChild(p);
      }
      sq.addEventListener("click", () => onSquare(name));
      boardEl.appendChild(sq);
    }
  }

  $("topTag").textContent = o === playerColor ? "Stockfish" : "You";
  $("bottomTag").textContent = o === playerColor ? "You" : "Stockfish";
  renderMoves();
  updateStatus();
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
    el.append(n, w, b);
  }
  el.scrollTop = el.scrollHeight;
}

function onSquare(name) {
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
  render();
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
    btn.textContent = GLYPH[t] + "\uFE0E";
    btn.setAttribute("aria-label", "Promote to " + t);
    btn.onclick = () => {
      hidePromo();
      makeMove(from, to, t);
    };
    box.appendChild(btn);
  });
  box.classList.remove("hidden");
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

function newGame() {
  stopSearch();
  hidePromo();
  game.reset();
  playerColor = $("colorSel").value;
  flipped = false;
  selected = null;
  targets = [];
  lastMove = null;
  $("engineInfo").innerHTML = "&nbsp;";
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

$("newBtn").onclick = newGame;
$("undoBtn").onclick = undo;
$("flipBtn").onclick = () => {
  flipped = !flipped;
  render();
};

$("skillIn").oninput = () => {
  $("skillVal").textContent = $("skillIn").value;
};
["skillIn", "hashSel", "threadsIn"].forEach((id) => {
  $(id).onchange = () => {
    if (!engineReady) return;
    if (searching) return;
    applyOptions();
    send("isready");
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
    $("threadsNote").textContent = "(1 thread: multithreading is off, reload once)";
  }
  render();
  startEngine();
})();