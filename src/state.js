export const game = new Chess();

export const eve = { w: null, b: null };

export const engines = {};

export const state = {
  chosenColor: "w",
  playerColor: "w",
  flipped: false,
  selected: null,
  targets: [],
  lastMove: null,
  engineKind: "stockfish",
  mode: "pve",
  eveSel: { w: "stockfish", b: "stockfish" },
  playingKind: "stockfish",
  searching: false,
  drag: null,
  overTimer: null,
  overDone: false,
  paused: false,
  premoves: [],
  freeMode: false,
  freePieces: {},
  freeNextMine: true,
};
