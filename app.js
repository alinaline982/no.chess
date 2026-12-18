const ENGINES = {
  nova: { name: "Nova", path: "engine/nova.js" },
  stockfish: { name: "Stockfish", path: "engine/stockfish-19.js" },
};

const game = new Chess();
let chosenColor = "w";
let playerColor = "w";
let flipped = false;
let selected = null;
let targets = [];
let lastMove = null;

let engineKind = "stockfish";
let mode = "pve";
let eveSel = { w: "stockfish", b: "stockfish" };
const eve = { w: null, b: null };
let playingKind = "stockfish";
const engines = {};
let searching = false;

let drag = null;
let overTimer = null;
let overDone = false;
let paused = false;
let premoves = [];

let freeMode = false;
let freePieces = {};
let freeNextMine = true;

const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const FILES = "abcdefgh";

const $ = (id) => document.getElementById(id);
const boardEl = $("board");
const SETTINGS_KEY = "chess-settings";
const GAME_KEY = "chess-game";
const EVE_KEY = "chess-eve-game";
const SETTING_IDS = ["timeSel", "threadsIn", "hashSel", "skillIn", "eveTime", "eveSkillW", "eveSkillB"];

const sounds = {
  move: new Audio("sound/chess_moving.wav"),
  victory: new Audio("sound/victory.mp3"),
  defeat: new Audio("sound/lose.mp3"),
};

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

Object.values(sounds).forEach((sound) => {
  sound.preload = "auto";
});

function playSound(name) {
  if (!$("soundToggle").checked) return;

  const sound = sounds[name];
  if (!sound) return;

  try {
    sound.currentTime = 0;
    const playback = sound.play();
    if (playback) playback.catch(() => {});
  } catch {}
}


function saveSettings() {
  const data = {
    color: chosenColor,
    engine: engineKind,
    sounds: $("soundToggle").checked,
    premove: $("premoveToggle").checked,
    autoReview: $("autoReviewToggle").checked,
    coachVoice: $("coachVoiceToggle").checked,
    eveW: eveSel.w,
    eveB: eveSel.b,
  };
  SETTING_IDS.forEach((id) => {
    if (!$(id).disabled) data[id] = $(id).value;
  });
  store(SETTINGS_KEY, { ...load(SETTINGS_KEY), ...data });
}

function saveGame() {
  const live = game.history().length && !game.game_over();
  if (mode === "eve") store(EVE_KEY, live ? { pgn: game.pgn(), kinds: [eveSel.w, eveSel.b] } : null);
  else store(GAME_KEY, live ? { pgn: game.pgn(), playerColor } : null);
}

function engineName() {
  return ENGINES[playingKind].name;
}

function eveLabel(color) {
  return (color === "w" ? "White" : "Black") + " (" + ENGINES[eveSel[color]].name + ")";
}

function sideName(color) {
  if (mode === "eve") return ENGINES[eveSel[color]].name;
  return color === playerColor ? "You" : engineName();
}

function thinkTime() {
  return mode === "eve" ? $("eveTime").value : $("timeSel").value;
}

function eveReady() {
  return !!(eve.w && eve.w.ready && eve.b && eve.b.ready);
}

function activeEngines() {
  const list = mode === "eve" ? [eve.w, eve.b] : [curEngine()];
  return list.filter(Boolean);
}

function pieceImg(color, type) {
  const img = document.createElement("img");
  img.src = "pieces/" + color + type + ".png";
  img.alt = "";
  img.draggable = false;
  return img;
}

function reducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clampThreads() {
  const el = $("threadsIn");
  const n = parseInt(el.value, 10) || 1;
  el.value = String(Math.min(Math.max(1, n), parseInt(el.max, 10) || 1));
  return el.value;
}

function curEngine() {
  return mode === "eve" ? eve[game.turn()] : engines[playingKind];
}

function curReady() {
  if (mode === "eve") return eveReady();
  const e = curEngine();
  return !!(e && e.ready);
}

async function preload(out) {
  const wasm = ENGINES.stockfish.path.replace(/\.js$/, ".wasm");
  const show =
    out ||
    ((text) => {
      if (engineKind === "stockfish") $("startMsg").textContent = text;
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
  } catch {
  }
}

async function addEngine(kind) {
  if (engines[kind]) return;
  const e = { kind, worker: null, ready: false, failed: false, ignoreBest: 0, dirty: false };
  engines[kind] = e;
  if (kind === "stockfish") await preload();
  spawn(e);
}

function spawn(e) {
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
  if (e.kind === engineKind) $("startMsg").textContent = msg;
  refreshStart();
  if (e.kind === playingKind) setStatus(msg);
}

function send(e, cmd) {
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

function applyOptions(e) {
  const skill = e.side ? $(e.side === "w" ? "eveSkillW" : "eveSkillB").value : $("skillIn").value;
  if (e.kind === "stockfish") {
    const isolated = window.crossOriginIsolated === true;
    let threads = isolated ? parseInt(clampThreads(), 10) : 1;
    if (e.side && eveSel.w === "stockfish" && eveSel.b === "stockfish") {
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

function markOptionsDirty() {
  Object.values(engines).forEach((e) => (e.dirty = true));
  [eve.w, eve.b].forEach((e) => e && (e.dirty = true));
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
  t.style.setProperty("--t", thinkTime() + "ms");
  t.classList.remove("on");
  void t.offsetWidth;
  t.classList.add("on");
}

function stopThink() {
  $("think").classList.remove("on");
}

function maybeEngineMove() {
  const e = curEngine();
  if (!e || !e.ready || searching || game.game_over()) return;
  if ($("gameScreen").hidden || freeMode || paused) return;
  if (mode === "pve" && game.turn() === playerColor) return;
  searching = true;
  updateStatus();
  startThink();
  if (e.dirty) applyOptions(e);
  send(e, positionCmd());
  send(e, "go movetime " + thinkTime());
}

function stopSearch() {
  if (!searching) return;
  const e = curEngine();
  if (e.kind === "nova") {
    e.worker.terminate();
    spawn(e);
    applyOptions(e);
  } else {
    send(e, "stop");
    e.ignoreBest++;
  }
  searching = false;
  stopThink();
}

function onBestMove(e, line) {
  if (e.ignoreBest > 0) {
    e.ignoreBest--;
    return;
  }
  if (e !== curEngine() || !searching) return;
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
    if (m) {lastMove = { from: m.from, to: m.to };
      playSound("move");
    }
  selected = null;
  targets = [];
  render(null, m ? moveAnim(m) : null);
  checkGameOver();
  if (mode === "eve") maybeEngineMove();
  else if (premoves.length) setTimeout(runPremove, reducedMotion() ? 0 : 220);
}

function orientation() {
  return (playerColor === "w") !== flipped ? "w" : "b";
}
function dispXY(name) {
  const f = FILES.indexOf(name[0]);
  const r = 8 - parseInt(name[1], 10);
  return orientation() === "w" ? { col: f, row: r } : { col: 7 - f, row: 7 - r };
}

function squareAt(x, y) {
  const r = boardEl.getBoundingClientRect();
  if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const col = Math.floor(((x - r.left) / r.width) * 8);
  const row = Math.floor(((y - r.top) / r.height) * 8);
  const o = orientation();
  const f = o === "w" ? col : 7 - col;
  const rk = o === "w" ? row : 7 - row;
  return FILES[f] + (8 - rk);
}

function moveAnim(m) {
  const list = [{ from: m.from, to: m.to }];
  if (m.flags.includes("k") || m.flags.includes("q")) {
    const rank = m.color === "w" ? "1" : "8";
    list.push(
      m.flags.includes("k") ? { from: "h" + rank, to: "f" + rank } : { from: "a" + rank, to: "d" + rank }
    );
  }
  return list;
}

function animateMoves(list) {
  if (reducedMotion()) return;
  list.forEach(({ from, to }) => {
    const sq = boardEl.querySelector('[data-sq="' + to + '"]');
    const el = sq && sq.querySelector(".piece");
    if (!el) return;
    const a = dispXY(from);
    const b = dispXY(to);
    const dx = a.col - b.col;
    const dy = a.row - b.row;
    const dur = Math.min(320, 130 + 40 * Math.hypot(dx, dy));
    sq.style.zIndex = "3";
    const anim = el.animate(
      [{ transform: "translate(" + dx * 100 + "%, " + dy * 100 + "%)" }, { transform: "translate(0, 0)" }],
      { duration: dur, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)" }
    );
    const done = () => (sq.style.zIndex = "");
    anim.onfinish = done;
    anim.oncancel = done;
  });
}

function render(focusSq, anim) {
  if (window.Review && Review.active) {
    Review.draw();
    return;
  }
  const o = orientation();
  const grid = freeMode ? freeGrid() : premoving() && premoves.length ? premovePosition().board() : game.board();
  const inCheckSq = !freeMode && game.in_check() ? findKing(game.turn()) : null;
  const myTurn = freeMode || premoving() || (mode === "pve" && !searching && !game.game_over() && game.turn() === playerColor);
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

      if (!freeMode && lastMove && (name === lastMove.from || name === lastMove.to)) sq.classList.add("last");
      if (name === selected) sq.classList.add("sel");
      if (name === inCheckSq) sq.classList.add("check");
      if (premoves.some((p) => name === p.from || name === p.to)) sq.classList.add("pre");
      if (!freeMode && targets.includes(name)) {
        sq.classList.add("target");
        if (piece) sq.classList.add("has-piece");
      }

      const mine = freeMode ? !!piece : piece && piece.color === playerColor;
      if (myTurn && (mine || canTarget(name, false))) {
        sq.tabIndex = 0;
        sq.setAttribute("role", "button");
      }
      if (myTurn && mine) sq.classList.add("playable");

      if (col === 0) sq.appendChild(coord("rank", String(8 - r)));
      if (row === 7) sq.appendChild(coord("file", FILES[f]));

      if (piece) {
        const p = document.createElement("span");
        p.className = "piece";
        p.appendChild(pieceImg(piece.color, piece.type));
        sq.appendChild(p);
        if (freeMode) {
          const del = document.createElement("button");
          del.type = "button";
          del.className = "del";
          del.setAttribute(
            "aria-label",
            "Remove " + (piece.color === "w" ? "white " : "black ") + NAMES[piece.type] + " on " + name
          );
          del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-minus"/></svg>';
          sq.appendChild(del);
        }
      }

      boardEl.appendChild(sq);
    }
  }

  const top = $("topTag");
  const bottom = $("bottomTag");
  top.querySelector(".name").textContent = sideName(o === "w" ? "b" : "w");
  bottom.querySelector(".name").textContent = sideName(o);
  top.dataset.side = o === "w" ? "b" : "w";
  bottom.dataset.side = o;
  $("evalBar").classList.toggle("flipped", o === "b");
  $("resultBtn").hidden = freeMode || !game.game_over();
  if (window.Review) Review.sync();

  renderMoves();
  updateStatus();
  if (!$("gameScreen").hidden) saveGame();

  if (anim) animateMoves(anim);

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

function premoving() {
  return (
    !freeMode &&
    mode === "pve" &&
    !paused &&
    !game.game_over() &&
    game.turn() !== playerColor &&
    $("premoveToggle").checked &&
    !$("gameScreen").hidden
  );
}

function flipToPlayer(fen) {
  const parts = fen.split(" ");
  parts[1] = playerColor;
  parts[3] = "-";
  return parts.join(" ");
}

function premovePosition() {
  let t = new Chess(flipToPlayer(game.fen()));
  for (let i = 0; i < premoves.length; i++) {
    const m = t.move({ from: premoves[i].from, to: premoves[i].to, promotion: "q" });
    if (!m) {
      premoves = premoves.slice(0, i);
      break;
    }
    t = new Chess(flipToPlayer(t.fen()));
  }
  return t;
}

function preMovesFrom(name) {
  return premovePosition()
    .moves({ square: name, verbose: true })
    .map((m) => m.to);
}

function setPremove(from, to, animate) {
  premoves.push({ from, to });
  selected = null;
  targets = [];
  render(null, animate ? [{ from, to }] : null);
}

function clearPremoves() {
  if (!premoves.length) return;
  premoves = [];
  render();
}

function runPremove() {
  const pm = premoves.shift();
  if (!pm) return;
  if (freeMode || paused || game.game_over() || game.turn() !== playerColor) {
    premoves = [];
    render();
    return;
  }
  const found = game.moves({ square: pm.from, verbose: true }).find((m) => m.to === pm.to);
  if (!found) {
    premoves = [];
    render();
    return;
  }
  makeMove(pm.from, pm.to, found.flags.includes("p") ? "q" : undefined, false);
}

function canPlay() {
  if (freeMode) return true;
  if (mode === "eve") return false;
  if (premoving()) return true;
  return curReady() && !searching && !game.game_over() && game.turn() === playerColor;
}

function movesFrom(name) {
  if (premoving()) return preMovesFrom(name);
  return game.moves({ square: name, verbose: true }).map((m) => m.to);
}

function onSquare(name, viaKeyboard) {
  if (!canPlay()) return;
  hidePromo();

  if (selected && canTarget(name, false)) {
    tryMove(selected, name, true);
    return;
  }

  const piece = pieceAt(name);
  const hadSelection = !!selected;
  if (piece && (freeMode || piece.color === playerColor)) {
    selected = name;
    targets = freeMode ? [] : movesFrom(name);
  } else {
    if (!hadSelection) premoves = [];
    selected = null;
    targets = [];
  }
  render(viaKeyboard ? name : null);
}

function tryMove(from, to, animate) {
  if (freeMode) {
    freeMove(from, to, animate);
    return;
  }
  if (premoving()) {
    setPremove(from, to, animate);
    return;
  }
  const found = game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!found.length) return;
  if (found.some((m) => m.flags.includes("p"))) showPromo(from, to, animate);
  else makeMove(from, to, undefined, animate);
}

function makeMove(from, to, promotion, animate) {
  const m = game.move({ from, to, promotion });
  if (!m) return;
    playSound("move");
  lastMove = { from: m.from, to: m.to };
  selected = null;
  targets = [];
  render(null, animate ? moveAnim(m) : moveAnim(m).slice(1));
  checkGameOver();
  maybeEngineMove();
}

boardEl.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const delBtn = e.target.closest && e.target.closest(".del");
  if (delBtn) {
    e.preventDefault();
    removePiece(delBtn.parentElement.dataset.sq);
    return;
  }
  if (drag || !canPlay()) return;
  const name = squareAt(e.clientX, e.clientY);
  if (!name) return;
  hidePromo();

  if (selected && canTarget(name, false)) {
    e.preventDefault();
    tryMove(selected, name, true);
    return;
  }

  const piece = pieceAt(name);
  const hadSelection = !!selected;
  if (piece && (freeMode || piece.color === playerColor)) {
    e.preventDefault();
    selected = name;
    targets = freeMode ? [] : movesFrom(name);
    drag = { id: e.pointerId, from: name, piece, x0: e.clientX, y0: e.clientY, active: false };
    try {
      boardEl.setPointerCapture(e.pointerId);
    } catch {}
    render();
  } else {
    if (!hadSelection) premoves = [];
    selected = null;
    targets = [];
    render();
  }
});

boardEl.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    startDrag();
    if (!drag) return;
  }
  moveGhost(e.clientX, e.clientY);
});

boardEl.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (!d.active) return;
  boardEl.classList.remove("dragging");
  setHover(d, null);
  const to = squareAt(e.clientX, e.clientY);
  if (to && canTarget(to, true)) {
    d.ghost.remove();
    const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
    if (fromEl) fromEl.classList.remove("dragging-from");
    tryMove(d.from, to, false);
  } else {
    snapBack(d);
  }
});

function cancelDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (!d.active) return;
  boardEl.classList.remove("dragging");
  setHover(d, null);
  snapBack(d);
}
boardEl.addEventListener("pointercancel", cancelDrag);
boardEl.addEventListener("contextmenu", (e) => {
  if (!premoves.length) return;
  e.preventDefault();
  selected = null;
  targets = [];
  clearPremoves();
});
boardEl.addEventListener("lostpointercapture", cancelDrag);

boardEl.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (e.target.closest && e.target.closest(".del")) return;
  const sq = e.target.closest && e.target.closest(".sq");
  if (!sq) return;
  e.preventDefault();
  onSquare(sq.dataset.sq, true);
});

boardEl.addEventListener("click", (e) => {
  if (e.detail !== 0) return;
  const del = e.target.closest && e.target.closest(".del");
  if (del) {
    removePiece(del.parentElement.dataset.sq);
    return;
  }
  const sq = e.target.closest && e.target.closest(".sq");
  if (sq) onSquare(sq.dataset.sq, true);
});

function startDrag() {
  const d = drag;
  const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
  const pieceEl = fromEl && fromEl.querySelector(".piece");
  if (!pieceEl) {
    drag = null;
    return;
  }
  const size = fromEl.getBoundingClientRect().width;
  const ghost = document.createElement("div");
  ghost.className = "piece drag-ghost";
  ghost.appendChild(pieceImg(d.piece.color, d.piece.type));
  ghost.style.width = size + "px";
  ghost.style.height = size + "px";
  document.body.appendChild(ghost);
  fromEl.classList.add("dragging-from");
  boardEl.classList.add("dragging");
  d.ghost = ghost;
  d.size = size;
  d.hover = null;
  d.active = true;
}

function moveGhost(x, y) {
  const d = drag;
  d.ghost.style.transform = "translate(" + (x - d.size / 2) + "px, " + (y - d.size / 2) + "px) scale(1.1)";
  const sq = squareAt(x, y);
  setHover(d, sq && canTarget(sq, true) ? sq : null);
}

function setHover(d, sq) {
  if (d.hover === sq) return;
  if (d.hover) {
    const old = boardEl.querySelector('[data-sq="' + d.hover + '"]');
    if (old) old.classList.remove("hover");
  }
  if (sq) {
    const el = boardEl.querySelector('[data-sq="' + sq + '"]');
    if (el) el.classList.add("hover");
  }
  d.hover = sq;
}

function snapBack(d) {
  const fromEl = boardEl.querySelector('[data-sq="' + d.from + '"]');
  const ghost = d.ghost;
  const done = () => {
    ghost.remove();
    if (fromEl) fromEl.classList.remove("dragging-from");
  };
  if (!fromEl || reducedMotion()) {
    done();
    return;
  }
  const r = fromEl.getBoundingClientRect();
  const anim = ghost.animate(
    [{ transform: ghost.style.transform }, { transform: "translate(" + r.left + "px, " + r.top + "px) scale(1)" }],
    { duration: 160, easing: "ease-out" }
  );
  anim.onfinish = done;
  anim.oncancel = done;
}

function showPromo(from, to, animate) {
  const box = $("promo");
  box.innerHTML = "";
  ["q", "r", "b", "n"].forEach((t) => {
    const btn = document.createElement("button");
    const p = document.createElement("span");
    p.className = "piece";
    p.appendChild(pieceImg(playerColor, t));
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

function hidePromo() {
  $("promo").classList.add("hidden");
}

function setStatus(t) {
  $("status").textContent = t;
}

function updateStatus() {
  if (freeMode) {
    setStatus("Free move: drag pieces anywhere. Tap the icon again to finish.");
    return;
  }
  if (!curReady()) return;
  const isEve = mode === "eve";
  const name = engineName();
  if (game.in_checkmate()) {
    const loser = game.turn();
    if (isEve) setStatus("Checkmate. " + eveLabel(loser === "w" ? "b" : "w") + " wins.");
    else setStatus(loser === playerColor ? "Checkmate. " + name + " wins." : "Checkmate. You win!");
  } else if (game.in_stalemate()) {
    setStatus("Draw by stalemate.");
  } else if (game.insufficient_material()) {
    setStatus("Draw by insufficient material.");
  } else if (game.in_threefold_repetition()) {
    setStatus("Draw by repetition.");
  } else if (game.in_draw()) {
    setStatus("Draw.");
  } else if (searching) {
    setStatus((isEve ? eveLabel(game.turn()) : name) + " is thinking…");
  } else if (isEve) {
    setStatus(eveLabel(game.turn()) + " to move.");
  } else {
    setStatus(game.in_check() ? "Your move. You are in check." : "Your move.");
  }
}

function checkGameOver() {
  clearTimeout(overTimer);
  if (!game.game_over() || overDone || $("gameScreen").hidden) return;
  overTimer = setTimeout(showOver, reducedMotion() ? 200 : 700);
}

function showOver() {
  if (!game.game_over() || overDone || $("gameScreen").hidden) return;
  overDone = true;
  const name = engineName();
  const icon = $("overIcon");
  icon.className = "over-icon";
  icon.textContent = "";
  let title, sub;

  if (mode === "eve" && game.in_checkmate()) {
    const winner = game.turn() === "w" ? "b" : "w";
    playSound("victory");
    title = eveLabel(winner) + " wins";
    sub = "By checkmate";
    icon.appendChild(pieceImg(winner, "k"));
  } else if (game.in_checkmate()) {
    const youWon = game.turn() !== playerColor;
    playSound(youWon ? "victory" : "defeat");
    title = youWon ? "You beat " + name + "!" : name + " wins";
    sub = "By checkmate";
    if (youWon) {
      icon.textContent = "🏆";
    } else {
      icon.appendChild(pieceImg(playerColor === "w" ? "b" : "w", "k"));
    }
  } else {
    title = "It's a draw";
    sub = game.in_stalemate()
      ? "By stalemate"
      : game.insufficient_material()
      ? "By insufficient material"
      : game.in_threefold_repetition()
      ? "By repetition"
      : "By the fifty-move rule";
    icon.textContent = "½";
  }

  $("overTitle").textContent = title;
  $("overSub").textContent = sub;
  if (!$("overDialog").open) $("overDialog").showModal();
  $("overRematch").focus();
}

function closeOver() {
  clearTimeout(overTimer);
  if ($("overDialog").open) $("overDialog").close();
}

function refreshStart() {
  const e = engines[engineKind];
  const ready = !!(e && e.ready);
  $("startBtn").disabled = !ready;
  if (!ready) {
    $("startBtn").textContent = e && e.failed ? "Engine unavailable" : "Loading engine…";
    $("freshBtn").hidden = true;
    return;
  }
  const resumable = (paused && mode === "pve") || !!load(GAME_KEY);
  $("startBtn").textContent = resumable ? "Resume game" : "Start game";
  $("freshBtn").hidden = !resumable;
  $("startMsg").textContent = "";
}

function showGameScreen() {
  $("deskTitle").textContent = mode === "eve" ? "Engine vs Engine" : "Play " + engineName();
  $("undoBtn").hidden = mode === "eve";
  paused = false;
  $("startScreen").classList.remove("paused");
  $("startScreen").hidden = true;
  $("gameScreen").inert = false;
  $("gameScreen").hidden = false;
  window.scrollTo(0, 0);
}

function showStartScreen() {
  premoves = [];
  leaveFree();
  stopSearch();
  hidePromo();
  closeOver();
  paused = false;
  $("startScreen").classList.remove("paused");
  $("gameScreen").inert = false;
  $("gameScreen").hidden = true;
  $("startScreen").hidden = false;
  mode = "pve";
  setPane("main");
  refreshStart();
  refreshEveStart();
  if (window.Review) Review.sync();
  window.scrollTo(0, 0);
}

function startGame() {
  const e = engines[engineKind];
  if (!e || !e.ready) return;
  mode = "pve";
  playingKind = engineKind;
  const saved = load(GAME_KEY);
  if (saved && game.load_pgn(saved.pgn)) {
    stopSearch();
    closeOver();
    overDone = false;
    playerColor = saved.playerColor;
    flipped = false;
    selected = null;
    targets = [];
    const h = game.history({ verbose: true });
    lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
    resetReadout();
    showGameScreen();
    if (e.dirty) applyOptions(e);
    render();
    maybeEngineMove();
  } else {
    startFresh();
  }
}

function startFresh() {
  const e = engines[engineKind];
  if (!e || !e.ready) return;
  mode = "pve";
  playingKind = engineKind;
  playerColor = chosenColor;
  showGameScreen();
  if (e.dirty) applyOptions(e);
  newGame();
}

function newGame() {
  premoves = [];
  leaveFree();
  stopSearch();
  hidePromo();
  closeOver();
  overDone = false;
  game.reset();
  flipped = false;
  selected = null;
  targets = [];
  lastMove = null;
  resetReadout();
  activeEngines().forEach((e) => {
    send(e, "ucinewgame");
    send(e, "isready");
  });
  render();
  maybeEngineMove();
}

function pieceAt(name) {
  if (freeMode) return freePieces[name] || null;
  if (premoving() && premoves.length) return premovePosition().get(name);
  return game.get(name);
}

function canTarget(name, drop) {
  if (freeMode) return !!selected && name !== selected && (drop || !freePieces[name]);
  return targets.includes(name);
}

function freeGrid() {
  const g = [];
  for (let r = 0; r < 8; r++) {
    const row = [];
    for (let f = 0; f < 8; f++) row.push(freePieces[FILES[f] + (8 - r)] || null);
    g.push(row);
  }
  return g;
}

function setFreeUI() {
  $("moveBtn").classList.toggle("on", freeMode);
  $("moveBtn").setAttribute("aria-pressed", String(freeMode));
  $("undoBtn").disabled = freeMode;
  $("topAdd").hidden = !freeMode;
  $("bottomAdd").hidden = !freeMode;
}

function enterFree() {
  if (freeMode || $("gameScreen").hidden) return;
  premoves = [];
  stopSearch();
  hidePromo();
  closeOver();
  freePieces = {};
  game.board().forEach((row, r) =>
    row.forEach((p, f) => {
      if (p) freePieces[FILES[f] + (8 - r)] = { type: p.type, color: p.color };
    })
  );
  freeNextMine = game.turn() === playerColor;
  freeMode = true;
  selected = null;
  targets = [];
  setFreeUI();
  render();
}

function leaveFree() {
  freeMode = false;
  freePieces = {};
  closePick();
  if ($("freeDialog").open) $("freeDialog").close();
  setFreeUI();
}

function freeMove(from, to, animate) {
  const p = freePieces[from];
  if (!p || from === to) return;
  freePieces[to] = p;
  delete freePieces[from];
  selected = null;
  render(null, animate ? [{ from, to }] : null);
}

function removePiece(name) {
  if (!freeMode || !freePieces[name]) return;
  delete freePieces[name];
  if (selected === name) selected = null;
  render();
}

function addPiece(color, type) {
  let best = null;
  let bestD = Infinity;
  for (let f = 0; f < 8; f++) {
    for (let r = 1; r <= 8; r++) {
      const name = FILES[f] + r;
      if (freePieces[name]) continue;
      const d = Math.hypot(f - 3.5, r - 4.5);
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
  }
  if (!best) return;
  freePieces[best] = { type, color };
  selected = best;
  render();
}

function closePick() {
  document.querySelectorAll(".pick").forEach((p) => (p.hidden = true));
  document.querySelectorAll(".add-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
}

function togglePick(tag) {
  const pick = tag.querySelector(".pick");
  if (!pick.hidden) {
    closePick();
    return;
  }
  closePick();
  const color = tag.dataset.side;
  pick.innerHTML = "";
  pick.dataset.color = color;
  ["q", "r", "b", "n", "p", "k"].forEach((t, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pick-item " + (i % 2 === 0 ? "light" : "dark");
    b.setAttribute("aria-label", "Add " + (color === "w" ? "white " : "black ") + NAMES[t]);
    b.appendChild(pieceImg(color, t));
    b.onclick = () => {
      closePick();
      addPiece(color, t);
    };
    pick.appendChild(b);
  });
  pick.hidden = false;
  tag.querySelector(".add-btn").setAttribute("aria-expanded", "true");
  pick.firstChild.focus();
}

function buildFen(turn) {
  const rows = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = freePieces[FILES[f] + rank];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p.color === "w" ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const at = (sq, c, t) => {
    const p = freePieces[sq];
    return !!p && p.color === c && p.type === t;
  };
  let cs = "";
  if (at("e1", "w", "k") && at("h1", "w", "r")) cs += "K";
  if (at("e1", "w", "k") && at("a1", "w", "r")) cs += "Q";
  if (at("e8", "b", "k") && at("h8", "b", "r")) cs += "k";
  if (at("e8", "b", "k") && at("a8", "b", "r")) cs += "q";
  return rows.join("/") + " " + turn + " " + (cs || "-") + " - 0 1";
}

function validateFree(turn) {
  const all = Object.keys(freePieces).map((k) => freePieces[k]);
  const count = (c, t) => all.filter((p) => p.color === c && p.type === t).length;
  if (count("w", "k") !== 1 || count("b", "k") !== 1) return "Each side needs exactly one king.";
  const badPawn = Object.keys(freePieces).some(
    (sq) => freePieces[sq].type === "p" && (sq[1] === "1" || sq[1] === "8")
  );
  if (badPawn) return "Pawns can't sit on the first or last rank.";
  const other = turn === "w" ? "b" : "w";
  const t = new Chess();
  if (!t.load(buildFen(other))) return "That position isn't valid.";
  if (t.in_check()) return "The side that isn't moving can't be in check.";
  return "";
}

function openFreeDialog() {
  closePick();
  $("freeErr").textContent = "";
  $("freeEngLabel").textContent = mode === "eve" ? "Black" : engineName();
  $("freeMeLabel").textContent = mode === "eve" ? "White" : "You";
  document.querySelector('input[name="freeNext"][value="' + (freeNextMine ? "me" : "engine") + '"]').checked = true;
  $("freeDialog").showModal();
}

function saveFree() {
  const next = document.querySelector('input[name="freeNext"]:checked').value;
  const turn = next === "me" ? playerColor : playerColor === "w" ? "b" : "w";
  const err = validateFree(turn);
  if (err) {
    $("freeErr").textContent = err;
    return;
  }
  if (!game.load(buildFen(turn))) {
    $("freeErr").textContent = "That position isn't valid.";
    return;
  }
  leaveFree();
  lastMove = null;
  selected = null;
  targets = [];
  overDone = false;
  resetReadout();
  activeEngines().forEach((e) => {
    send(e, "ucinewgame");
    send(e, "isready");
  });
  render();
  checkGameOver();
  maybeEngineMove();
}

function discardFree() {
  leaveFree();
  selected = null;
  targets = [];
  render();
  maybeEngineMove();
}

$("moveBtn").onclick = () => (freeMode ? openFreeDialog() : enterFree());
$("topAdd").onclick = () => togglePick($("topTag"));
$("bottomAdd").onclick = () => togglePick($("bottomTag"));
$("freeSave").onclick = saveFree;
$("freeDiscard").onclick = discardFree;
$("freeClose").onclick = () => $("freeDialog").close();
$("freeDialog").addEventListener("click", (e) => {
  if (e.target === $("freeDialog")) $("freeDialog").close();
});
document.addEventListener("pointerdown", (e) => {
  if (!(e.target.closest && e.target.closest(".side-tag"))) closePick();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closePick();
    if (premoves.length) {
      selected = null;
      targets = [];
      clearPremoves();
    }
  }
});

function undo() {
  premoves = [];
  stopSearch();
  hidePromo();
  closeOver();
  overDone = false;
  game.undo();
  if (game.turn() !== playerColor && game.history().length) game.undo();
  const h = game.history({ verbose: true });
  lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  selected = null;
  targets = [];
  render();
  maybeEngineMove();
}

function pauseGame() {
  paused = true;
  premoves = [];
  $("gameScreen").inert = true;
  if (mode === "eve") {
    stopSearch();
    setStatus("Paused.");
  }
  $("pauseScreen").hidden = false;
  $("resumeBtn").focus();
}

function resumeGame() {
  if (!paused) return;
  if (mode === "eve" ? !eveReady() : !curReady()) return;
  paused = false;
  $("pauseScreen").hidden = true;
  $("gameScreen").inert = false;
  refreshStart();
  refreshEveStart();
  render();
  maybeEngineMove();
}

function pauseToMenu() {
  paused = false;
  $("pauseScreen").hidden = true;
  showStartScreen();
}

function endGame() {
  stopSearch();
  game.reset();
  selected = null;
  targets = [];
  lastMove = null;
  store(mode === "eve" ? EVE_KEY : GAME_KEY, null);
  showStartScreen();
}

$("startBtn").onclick = () => (paused ? resumeGame() : startGame());
$("freshBtn").onclick = startFresh;
$("homeBtn").onclick = endGame;
$("pauseBtn").onclick = pauseGame;
$("resumeBtn").onclick = resumeGame;
$("menuBtn").onclick = pauseToMenu;
$("undoBtn").onclick = undo;
$("flipBtn").onclick = () => {
  flipped = !flipped;
  render();
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && paused && !$("settingsDialog").open) resumeGame();
});

const settingsDlg = $("settingsDialog");
const overDlg = $("overDialog");

function openSettings() {
  const inEve = $("gameScreen").hidden ? $("startCard").dataset.pane === "eve" : mode === "eve";
  $("settingsBlock").dataset.mode = inEve ? "eve" : "pve";
  $("settingsBlock").dataset.engine = inEve
    ? eveSel.w === "stockfish" || eveSel.b === "stockfish"
      ? "stockfish"
      : "nova"
    : $("gameScreen").hidden
    ? engineKind
    : playingKind;
  const noEngineOptions = inEve && $("settingsBlock").dataset.engine === "nova";
  setSettingsTab(noEngineOptions ? "game" : "engine");
  settingsDlg.showModal();
}

function setSettingsTab(tab) {
  $("settingsBlock").dataset.tab = tab;
  [["engine", "tabEngine"], ["game", "tabGame"]].forEach(([name, id]) => {
    $(id).classList.toggle("on", name === tab);
    $(id).setAttribute("aria-selected", String(name === tab));
  });
}
$("tabEngine").onclick = () => setSettingsTab("engine");
$("tabGame").onclick = () => setSettingsTab("game");
$("gearStart").onclick = openSettings;
$("gearGame").onclick = openSettings;
$("gearEve").onclick = openSettings;
$("settingsClose").onclick = () => settingsDlg.close();

[settingsDlg, overDlg].forEach((dlg) => {
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
});

$("overClose").onclick = closeOver;
$("overNew").onclick = () => {
  closeOver();
  newGame();
};
$("resultBtn").onclick = () => {
  overDone = false;
  showOver();
};
$("overRematch").onclick = () => {
  if (mode === "eve") swapEveSides();
  else playerColor = playerColor === "w" ? "b" : "w";
  newGame();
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

$("engineSel").onchange = () => {
  engineKind = $("engineSel").value;
  $("startMsg").textContent = "";
  addEngine(engineKind);
  refreshStart();
  saveSettings();
};

$("skillIn").oninput = () => {
  $("skillVal").textContent = $("skillIn").value;
};
$("soundToggle").onchange = saveSettings;
$("premoveToggle").onchange = () => {
  if (!$("premoveToggle").checked) {
    selected = null;
    targets = [];
    premoves = [];
    if (!$("gameScreen").hidden && !freeMode) render();
  }
  saveSettings();
};
$("autoReviewToggle").onchange = () => {
  saveSettings();
  if (window.Review) Review.sync();
};
$("coachVoiceToggle").onchange = saveSettings;
SETTING_IDS.forEach((id) => {
  $(id).onchange = () => {
    if (id === "threadsIn") clampThreads();
    if (id !== "timeSel" && id !== "eveTime") markOptionsDirty();
    saveSettings();
  };
});

const otherKind = (k) => (k === "nova" ? "stockfish" : "nova");
const cardEl = $("startCard");
const cardView = $("cardView");

function fitPane() {
  const p = cardEl.dataset.pane === "eve" ? $("paneEve") : $("paneMain");
  if (p.offsetHeight) cardView.style.height = p.offsetHeight + "px";
}

function setPane(pane, focusNav) {
  cardEl.dataset.pane = pane;
  $("paneMain").inert = pane !== "main";
  $("paneEve").inert = pane !== "eve";
  fitPane();
  if (pane === "eve") prepareEve();
  else if (!(mode === "eve" && !$("gameScreen").hidden)) disposeEve();
  refreshEveStart();
  if (focusNav) (pane === "eve" ? $("toMain") : $("toEve")).focus({ preventScroll: true });
  cardView.scrollLeft = 0;
}

function syncEveUI() {
  const { w, b } = eveSel;
  $("whiteSel").value = w;
  $("blackSel").value = b;
  $("matchSel").value = w === b ? (w === "nova" ? "nova-nova" : "sf-sf") : "nova-sf";
  $("eveNameW").textContent = ENGINES[w].name;
  $("eveNameB").textContent = ENGINES[b].name;
  $("eveSkillValW").textContent = $("eveSkillW").value;
  $("eveSkillValB").textContent = $("eveSkillB").value;
}

function setEve(w, b) {
  eveSel = { w, b };
  syncEveUI();
  saveSettings();
  prepareEve();
}

function swapEveSides() {
  eveSel = { w: eveSel.b, b: eveSel.w };
  const s = $("eveSkillW").value;
  $("eveSkillW").value = $("eveSkillB").value;
  $("eveSkillB").value = s;
  [eve.w, eve.b] = [eve.b, eve.w];
  if (eve.w) eve.w.side = "w";
  if (eve.b) eve.b.side = "b";
  markOptionsDirty();
  syncEveUI();
  saveSettings();
}

function disposeSide(side) {
  const e = eve[side];
  if (!e) return;
  e.disposed = true;
  if (e.worker) e.worker.terminate();
  eve[side] = null;
}

function disposeEve() {
  disposeSide("w");
  disposeSide("b");
  searching = mode === "eve" ? false : searching;
  $("eveMsg").textContent = "";
}

async function prepareEve() {
  ["w", "b"].forEach((side) => {
    if (eve[side] && eve[side].kind !== eveSel[side]) disposeSide(side);
    if (!eve[side]) {
      eve[side] = { kind: eveSel[side], side, worker: null, ready: false, failed: false, ignoreBest: 0, dirty: false, started: false, disposed: false };
    }
  });
  refreshEveStart();
  const todo = [eve.w, eve.b].filter((e) => e && !e.started);
  todo.forEach((e) => (e.started = true));
  if (todo.some((e) => e.kind === "stockfish")) await preload((text) => ($("eveMsg").textContent = text));
  todo.forEach((e) => {
    if (!e.disposed) spawn(e);
  });
}

function refreshEveStart() {
  const ready = eveReady();
  const lock = paused && mode === "eve";
  ["matchSel", "whiteSel", "blackSel"].forEach((id) => ($(id).disabled = lock));
  const btn = $("eveStartBtn");
  btn.disabled = !ready;
  if (!ready) {
    const failed = [eve.w, eve.b].some((e) => e && e.failed);
    btn.textContent = failed ? "Engine unavailable" : "Loading engines…";
    $("eveFreshBtn").hidden = true;
    return;
  }
  const saved = load(EVE_KEY);
  const sameSetup = !!saved && saved.kinds && saved.kinds[0] === eveSel.w && saved.kinds[1] === eveSel.b;
  const resumable = lock || sameSetup;
  btn.textContent = resumable ? "Resume match" : "Start match";
  $("eveFreshBtn").hidden = !resumable;
  $("eveMsg").textContent = "";
}

function startEve(fresh) {
  if (!eveReady()) return;
  mode = "eve";
  playerColor = "w";
  const saved = fresh ? null : load(EVE_KEY);
  const ok = !!saved && saved.kinds && saved.kinds[0] === eveSel.w && saved.kinds[1] === eveSel.b && game.load_pgn(saved.pgn);
  showGameScreen();
  if (!ok) {
    newGame();
    return;
  }
  stopSearch();
  closeOver();
  overDone = false;
  flipped = false;
  selected = null;
  targets = [];
  const h = game.history({ verbose: true });
  lastMove = h.length ? { from: h[h.length - 1].from, to: h[h.length - 1].to } : null;
  resetReadout();
  render();
  maybeEngineMove();
}

function positionCmd() {
  const hdr = game.header();
  const startFen = hdr && hdr.FEN ? hdr.FEN : null;
  const hist = game.history({ verbose: true });
  const t = startFen ? new Chess(startFen) : new Chess();
  hist.forEach((m) => t.move({ from: m.from, to: m.to, promotion: m.promotion }));
  if (t.fen() !== game.fen()) return "position fen " + game.fen();
  const moves = hist.map((m) => m.from + m.to + (m.promotion || ""));
  return "position " + (startFen ? "fen " + startFen : "startpos") + (moves.length ? " moves " + moves.join(" ") : "");
}

$("toEve").onclick = () => setPane("eve", true);
$("toMain").onclick = () => setPane("main", true);
$("eveStartBtn").onclick = () => (paused ? resumeGame() : startEve(false));
$("eveFreshBtn").onclick = () => {
  if (paused) {
    paused = false;
    $("startScreen").classList.remove("paused");
    $("gameScreen").inert = false;
    refreshEveStart();
  }
  startEve(true);
};
$("whiteSel").onchange = () => setEve($("whiteSel").value, otherKind($("whiteSel").value));
$("blackSel").onchange = () => setEve(otherKind($("blackSel").value), $("blackSel").value);
$("matchSel").onchange = () => {
  const v = $("matchSel").value;
  if (v === "sf-sf") setEve("stockfish", "stockfish");
  else if (v === "nova-nova") setEve("nova", "nova");
  else if (eveSel.w === eveSel.b) setEve("nova", "stockfish");
};
$("eveSkillW").oninput = () => ($("eveSkillValW").textContent = $("eveSkillW").value);
$("eveSkillB").oninput = () => ($("eveSkillValB").textContent = $("eveSkillB").value);
if ("ResizeObserver" in window) {
  const ro = new ResizeObserver(fitPane);
  ro.observe($("paneMain"));
  ro.observe($("paneEve"));
}

async function loadVersion() {
  try {
    const res = await fetch("version.json", { cache: "no-store" });
    const v = (await res.json()).version;
    if (!v) return;
    $("appVersion").textContent = "Version " + v;
    $("startVersion").textContent = "v" + v;
  } catch {}
}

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

  loadVersion();

  const saved = load(SETTINGS_KEY) || {};
  if (typeof saved.sounds === "boolean") {
    $("soundToggle").checked = saved.sounds;
  }
  ["premove", "autoReview", "coachVoice"].forEach((k) => {
    if (typeof saved[k] === "boolean") $(k + "Toggle").checked = saved[k];
  });
  if (saved.engine === "ours") saved.engine = "nova";
  SETTING_IDS.forEach((id) => {
    if (saved[id] !== undefined && !$(id).disabled) $(id).value = saved[id];
  });
  clampThreads();
  $("skillVal").textContent = $("skillIn").value;
  if (saved.color === "b" || saved.color === "w") pickColor(saved.color);
  if (ENGINES[saved.engine]) {
    engineKind = saved.engine;
    $("engineSel").value = engineKind;
  }
  playingKind = engineKind;
  if (ENGINES[saved.eveW] && ENGINES[saved.eveB]) eveSel = { w: saved.eveW, b: saved.eveB };
  syncEveUI();
  fitPane();

  render();
  addEngine(engineKind);
})();